"""``devaneio mesa``: o dono do servidor cuida das mesas pelo terminal (rule 05, item 13).

Numa máquina exposta o editor fica desligado, e é por aqui que se libera vaga (``arquivar``) e que se revoga o que
vazou: o convite (``trocar-convite``) e o token ou a conta de um assento (``tirar``). Quem muda pega a trava da pasta de
dados, então pede o servidor parado; ``listar`` só lê e roda com ele no ar.
"""

from __future__ import annotations

import sys
from dataclasses import replace
from pathlib import Path

from pydantic import ValidationError

from devaneio.game import Player, TableMeta

from .auth import hash_secret, new_invite
from .cli_tools import opened_database, tool_parser
from .database import DB_NAME
from .errors import ApiFailure, DatabaseError
from .folders import resolve_folders
from .models import MAX_NAME
from .storage import Record, Storage

_REMOVED = " (removido)"


class _Refused(Exception):
    """O que foi pedido não vale; a mensagem vai ao dono."""


def table_main(argv: list[str]) -> int:
    """``devaneio mesa <ação>``; devolve o código de saída."""
    parser = tool_parser(
        "mesa",
        "Cuida das mesas. 'listar' mostra as ativas e os assentos; as outras pedem o servidor parado: 'arquivar' "
        "libera a vaga, 'trocar-convite' invalida o convite anterior e 'tirar' revoga o token ou a conta de um assento "
        "(os personagens ficam na partida).",
    )
    parser.add_argument("acao", choices=["listar", "arquivar", "trocar-convite", "tirar"])
    parser.add_argument("mesa", nargs="?", help="o id da mesa (menos em 'listar')")
    parser.add_argument("jogador", nargs="?", help="o id do assento, como p2 (só em 'tirar')")
    args = parser.parse_args(argv)
    try:
        if args.acao != "listar" and args.mesa is None:
            raise _Refused("diga o id da mesa")
        if args.acao == "tirar" and args.jogador is None:
            raise _Refused("diga o assento (como p2); 'listar' mostra")
        _, data_dir, _ = resolve_folders(args, Path.cwd())
        if not (data_dir / DB_NAME).is_file():
            raise _Refused(f"não há banco em {data_dir}")
        reading = args.acao == "listar"
        with opened_database(data_dir, migrate_db=not reading, lock=not reading) as (_, storage):
            if reading:
                _list(storage)
            elif args.acao == "arquivar":
                if not storage.archive(args.mesa):
                    raise _Refused(f"não há mesa ativa {args.mesa}")
                print(f"Mesa {args.mesa} arquivada.")
            elif args.acao == "trocar-convite":
                _rotate_invite(storage, args.mesa)
            else:
                _remove_seat(storage, args.mesa, args.jogador)
    except (_Refused, ApiFailure, ValueError, DatabaseError, OSError) as exc:
        message = exc.message if isinstance(exc, ApiFailure) else str(exc)
        print(f"erro: {message}", file=sys.stderr)
        return 1
    return 0


def _open(storage: Storage, table_id: str) -> tuple[Record, TableMeta]:
    record = storage.read(table_id)
    if record is None:
        raise _Refused(f"não há mesa ativa {table_id}")
    try:
        return record, TableMeta.model_validate_json(record.meta)
    except ValidationError:
        raise _Refused(f"não consegui ler a mesa {table_id}") from None


def _list(storage: Storage) -> None:
    for table_id in storage.table_ids():
        _, table = _open(storage, table_id)
        seats = ", ".join(f"{pid} {player.name}" for pid, player in table.players.items())
        print(f"{table_id}  {table.phase:<8} {seats}")


def _rotate_invite(storage: Storage, table_id: str) -> None:
    record, table = _open(storage, table_id)
    code = new_invite()
    changed = table.model_copy(update={"invite_hash": hash_secret(code)})
    storage.save(table_id, replace(record, meta=changed.model_dump_json()))
    print("O convite anterior deixou de valer.")
    print(f"Código: {code}")
    print(f"Link: <endereço do servidor>/#/entrar/{table_id}/{code}")


def _remove_seat(storage: Storage, table_id: str, player_id: str) -> None:
    record, table = _open(storage, table_id)
    player = table.players.get(player_id)
    if player is None:
        raise _Refused(f"não há o assento {player_id} nesta mesa")
    if player.role == "host":
        raise _Refused("o assento do anfitrião não é removido")
    # O assento fica (o id não pode ser reaproveitado: os sussurros são por ele), sem credencial nem personagens.
    removed = Player(name=player.name[: MAX_NAME - len(_REMOVED)] + _REMOVED, role=player.role)
    changed = table.model_copy(update={"players": {**table.players, player_id: removed}})
    storage.save(table_id, replace(record, meta=changed.model_dump_json()))
    print(f"Assento {player_id} ({player.name}) sem acesso à mesa {table_id}.")
