"""Sobe a mesa em grupo.

Uso: ``devaneio`` (ou ``python -m devaneio.server``) dentro do projeto (ou ``--campanhas DIR --dados DIR [--web DIR]``).

Por padrão escuta só em 127.0.0.1. Com ``--host 0.0.0.0`` o tráfego é HTTP em claro (tokens
inclusive): use rede local, VPN ou um proxy TLS na frente. O editor de campanhas está sempre ligado
(``--sem-editor`` desliga) e só atende pedidos feitos desta máquina, por ``localhost``.
"""

from __future__ import annotations

import argparse
import ipaddress
import math
import os
import sys
import threading
import time
import webbrowser
from importlib import metadata
from pathlib import Path

from devaneio.game import LlmConfig, LlmError

from .accesslog import use_color
from .accounts import DEFAULT_MAX_ACCOUNTS, AccountService
from .app import COPILOT_COOLDOWN, MAX_TABLES_PER_ACCOUNT, SAY_COOLDOWN, TableService
from .auto_backup import DEFAULT_EVERY, DEFAULT_KEEP, BackupRoutine
from .banner import banner
from .catalog import Catalog, CatalogError
from .cli_tools import TOOLS, warn_about_old_saves
from .database import DB_NAME, Database, acquire_instance_lock
from .editor import EditorService
from .errors import DatabaseError
from .files import prepare_data_dir
from .folders import resolve_folders
from .http import DEFAULT_MAX_CONNECTIONS, make_server
from .metrics import Metrics
from .metrics_http import make_metrics_server
from .metrics_sources import watch_server
from .migrations import migrate
from .reload import RELOAD_FLAG, watch_and_restart
from .restore_tool import restore_main
from .settings_store import SettingsStore
from .static import StaticError, StaticSite
from .storage import Storage
from .table_tool import table_main


def seconds(raw: str) -> float:
    """Converte um argumento em segundos finitos e não negativos.

    ``nan`` e valores negativos desligariam o limite, e ``inf`` faria o servidor falhar na
    primeira conta.
    """
    value = float(raw)
    if not math.isfinite(value) or value < 0:
        raise argparse.ArgumentTypeError(f"{raw!r} não é um número de segundos finito e >= 0")
    return value


def browser_url(host: str, port: int) -> str:
    """O endereço que o anfitrião abre: ``localhost`` sempre que o servidor escuta nesta máquina."""
    if host in ("::1", "[::1]"):
        return f"http://[::1]:{port}"
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return f"http://{host}:{port}"
    # Escutar em todas as interfaces também vale por localhost.
    if ip.is_loopback or ip.is_unspecified:
        return f"http://localhost:{port}"
    return f"http://[{host}]:{port}" if ip.version == 6 else f"http://{host}:{port}"


def main(argv: list[str] | None = None) -> int:
    """Sobe o servidor da mesa em grupo; devolve o código de saída do processo."""
    arguments = sys.argv[1:] if argv is None else argv
    tools = {**TOOLS, "mesa": table_main, "restaurar": restore_main}
    if arguments[:1] and arguments[0] in tools:
        return tools[arguments[0]](arguments[1:])
    parser = argparse.ArgumentParser(prog="devaneio", description="Devaneio: mesa em grupo.")
    parser.add_argument(
        "--campanhas",
        type=Path,
        default=None,
        help="pasta com campanhas (*.json); padrão: campaigns/ do projeto",
    )
    parser.add_argument(
        "--dados",
        type=Path,
        default=None,
        help="pasta onde as mesas são gravadas; padrão: mesas/ do projeto",
    )
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--porta", type=int, default=8765)
    parser.add_argument(
        "--max-mesas", type=int, default=100, help="limite de mesas na pasta de dados"
    )
    parser.add_argument(
        "--max-mesas-por-conta",
        type=int,
        default=MAX_TABLES_PER_ACCOUNT,
        help="mesas não encerradas que uma conta pode hospedar",
    )
    parser.add_argument(
        "--intervalo-say",
        type=seconds,
        default=SAY_COOLDOWN,
        help="segundos mínimos entre dois textos livres do mesmo jogador (custo do LLM)",
    )
    parser.add_argument(
        "--intervalo-copiloto",
        type=seconds,
        default=COPILOT_COOLDOWN,
        help="segundos mínimos entre duas consultas ao copiloto do anfitrião (custo do LLM)",
    )
    parser.add_argument(
        "--teto-llm-dia",
        type=int,
        default=0,
        help=(
            "máximo de pedidos ao mestre (texto livre, conversa com NPC e copiloto) por dia no servidor inteiro; "
            "ao estourar, o jogo segue pelos comandos até o dia seguinte. 0: sem teto (padrão)"
        ),
    )
    parser.add_argument(
        "--max-conexoes",
        type=int,
        default=DEFAULT_MAX_CONNECTIONS,
        help="máximo de conexões simultâneas (as esperas de mudança contam); acima, 503. 0: sem teto",
    )
    parser.add_argument(
        "--segredos-no-llm",
        action="store_true",
        help="envia os segredos dos NPCs ao LLM da mesa (a fala dele chega a todos os jogadores)",
    )
    parser.add_argument(
        "--web",
        type=Path,
        default=None,
        help="pasta do build do front (index.html); padrão: o build do projeto, se existir",
    )
    parser.add_argument(
        "--sem-llm", action="store_true", help="ignora o LLM configurado (na tela ou no ambiente)"
    )
    parser.add_argument(
        "--sem-editor",
        action="store_true",
        help="desliga o editor de campanhas (ligado por padrão; só atende pedidos desta máquina)",
    )
    parser.add_argument(
        "--proxy-https",
        action="store_true",
        help=(
            "há um proxy ou túnel HTTPS na mesma máquina, na frente do servidor (ele PRECISA mandar X-Forwarded-Proto): confia nesse cabeçalho "
            "(só vale com o servidor em loopback, o padrão). Sem isso, contas só funcionam em localhost"
        ),
    )
    parser.add_argument(
        "--max-contas",
        type=int,
        default=DEFAULT_MAX_ACCOUNTS,
        help="limite de contas de usuário neste servidor",
    )
    parser.add_argument(
        "--backup-dir",
        type=Path,
        default=None,
        help=(
            "liga o backup automático do banco nesta pasta (uma cópia por dia, sem a chave do LLM; "
            "leva hashes de senha, então guarde com cuidado). Desligado por padrão"
        ),
    )
    parser.add_argument(
        "--backup-cada",
        type=seconds,
        default=DEFAULT_EVERY,
        help="segundos entre duas cópias do backup automático; padrão: um dia",
    )
    parser.add_argument(
        "--backup-guardar",
        type=int,
        default=DEFAULT_KEEP,
        help="quantas cópias mais novas o backup automático mantém; padrão: 14",
    )
    parser.add_argument(
        "--porta-metricas",
        type=int,
        default=None,
        help=(
            "liga as métricas no formato Prometheus (GET /metrics) nesta porta, só em 127.0.0.1 e fora do proxy do app; "
            "0 escolhe uma porta livre. Desligado por padrão"
        ),
    )
    parser.add_argument(
        "--sem-navegador", action="store_true", help="não abre o navegador ao subir"
    )
    parser.add_argument(
        RELOAD_FLAG,
        action="store_true",
        help="desenvolvimento: reinicia o servidor quando o código Python muda (precisa do extra dev)",
    )
    args = parser.parse_args(arguments)
    if args.teto_llm_dia < 0 or args.max_conexoes < 0:
        parser.error("--teto-llm-dia e --max-conexoes não podem ser negativos")
    if args.backup_guardar < 1 or (args.backup_dir is not None and args.backup_cada <= 0):
        parser.error("--backup-guardar precisa ser >= 1 e --backup-cada, > 0")
    if args.porta_metricas is not None and not 0 <= args.porta_metricas <= 65535:
        parser.error("--porta-metricas precisa ficar entre 0 e 65535")
    if args.porta_metricas and args.porta_metricas == args.porta:
        parser.error("--porta-metricas precisa ser diferente de --porta")
    if args.recarregar:
        return watch_and_restart(arguments)

    metrics = None
    if args.porta_metricas is not None:
        metrics = Metrics(
            version=metadata.version("devaneio"),
            commit=os.environ.get("DEVANEIO_COMMIT", "unknown"),
        )
    try:
        campaigns_dir, data_dir, web_dir = resolve_folders(args, Path.cwd())
        catalog = Catalog(campaigns_dir)
        environment = None if args.sem_llm else LlmConfig.from_env(os.environ)
        static = StaticSite(web_dir) if web_dir is not None else None
        data_dir = prepare_data_dir(data_dir)
        instance_lock = acquire_instance_lock(data_dir)  # fica aberto até o processo sair
        db = Database(data_dir / DB_NAME)
        migrate(db)
        settings = SettingsStore(db, data_dir, environment=environment, disabled=args.sem_llm)
        storage = Storage(
            db,
            max_tables=args.max_mesas,
            llm_daily_limit=args.teto_llm_dia,
            metrics=metrics,
        )
    except (
        ValueError,
        CatalogError,
        DatabaseError,
        LlmError,
        StaticError,
        OSError,
    ) as exc:
        print(f"erro: {exc}", file=sys.stderr)
        return 1
    service = TableService(
        catalog,
        storage,
        llm=settings.effective,
        say_cooldown=args.intervalo_say,
        copilot_cooldown=args.intervalo_copiloto,
        llm_secrets=args.segredos_no_llm,
        max_tables_per_account=args.max_mesas_por_conta,
    )
    editor = None if args.sem_editor else EditorService(catalog, storage, settings)
    accounts = AccountService(
        db,
        clock=time.time,
        max_accounts=args.max_contas,
    )
    server = make_server(
        args.host,
        args.porta,
        service,
        static,
        editor,
        accounts=accounts,
        trust_proxy=args.proxy_https,
        max_connections=args.max_conexoes,
        metrics=metrics,
    )
    port = server.server_address[1]
    if args.host not in ("127.0.0.1", "localhost", "::1"):
        print(
            f"aviso: escutando em {args.host}: HTTP em claro, inclusive tokens. "
            "Use rede local, VPN ou um proxy TLS.",
            file=sys.stderr,
        )
    if args.proxy_https and args.host not in ("127.0.0.1", "localhost", "::1"):
        print(
            f"aviso: --proxy-https com --host {args.host}: o servidor também está ao alcance da rede, sem passar pelo "
            "proxy. Deixe-o em 127.0.0.1 (o padrão) para só o proxy chegar nele.",
            file=sys.stderr,
        )
    llm = settings.effective()
    if llm is not None and llm.clear_key_warning is not None:
        print(f"aviso: {llm.clear_key_warning}", file=sys.stderr)
    url = browser_url(args.host, port)
    # Escutando só num endereço da rede, `localhost` nem conecta: o editor não está ao alcance e não se promete.
    editor_reachable = (
        editor is not None
        and static is not None
        and url.startswith(("http://localhost:", "http://[::1]:"))
    )
    llm = settings.effective()
    print(
        banner(
            address=f"http://{args.host}:{port}",
            campaigns=len(catalog.summaries()),
            campaigns_dir=campaigns_dir,
            data_dir=data_dir,
            editor_url=url if editor_reachable else None,
            llm=None if llm is None else llm.description,
            color=use_color(sys.stdout),
        )
    )
    warn_about_old_saves(storage, catalog, data_dir)
    if static is None:
        print(
            "O app ainda não foi construído (cd frontend/app && npm run build): só a API responde.",
            file=sys.stderr,
        )
    if static is not None and not args.sem_navegador:
        webbrowser.open(url)
    routine = None
    if args.backup_dir is not None:
        routine = BackupRoutine(
            db, args.backup_dir, every=args.backup_cada, keep=args.backup_guardar
        )
    if metrics is not None:
        watch_server(metrics, storage=storage, accounts=accounts, backup=routine)
    metrics_server = None
    if metrics is not None:
        try:
            metrics_server = make_metrics_server(args.porta_metricas, metrics)
        except OSError as exc:
            print(f"erro: métricas: {exc}", file=sys.stderr)
            server.server_close()
            db.close()
            if instance_lock is not None:
                instance_lock.close()
            return 1
        threading.Thread(target=metrics_server.serve_forever, name="metricas", daemon=True).start()
        print(f"Métricas em http://127.0.0.1:{metrics_server.server_address[1]}/metrics")
    if routine is not None:
        routine.start()
        print(
            f"Backup automático em {args.backup_dir} (guarda as {args.backup_guardar} mais novas)."
        )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nEncerrando.")
    finally:
        server.server_close()
        if metrics_server is not None:
            metrics_server.shutdown()
            metrics_server.server_close()
        if routine is not None:
            routine.stop()
        db.close()
        if instance_lock is not None:
            instance_lock.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
