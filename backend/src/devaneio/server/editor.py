"""O editor de campanhas: validar, listar, criar e regravar arquivos da pasta de campanhas.

Está sempre ligado (``--sem-editor`` desliga), mas só atende pedidos vindos da própria máquina (rule 05,
item 25). O único dado da requisição que vira nome de arquivo é o id da campanha, um slug: o arquivo é
sempre ``<pasta>/<id>.json``. A escrita é atômica e só acontece sem erro de validação; campanha que
alguma mesa usa não é sobrescrita, porque as mesas a relêem do arquivo dela.
"""

from __future__ import annotations

import ipaddress
import json
import os
import shutil
import sys
import tempfile
import threading
from collections.abc import Callable
from dataclasses import asdict
from pathlib import Path
from typing import Any

from sqlalchemy.exc import SQLAlchemyError

from devaneio.engine import EngineError, preview_max_hp
from devaneio.game import (
    DraftInvalidError,
    GameError,
    UnknownRuleError,
    check_campaign_data,
    connect_llm,
    draft_campaign,
    load_rules_by_id,
    preview_contexts,
    rules_ids,
    try_rule,
)
from devaneio.llm import ChatClient, LlmConfig, LlmError
from devaneio.rules import ItemRef, Phrases, RuleSystem, campaign_cycles
from devaneio.schema import ID_REGEX, Campaign, CampaignIntegrityError, load_campaign

from .catalog import Catalog, CatalogError
from .database import StorageBusy
from .drafts import CampaignDrafts, version_of
from .editor_tables import EditorTables
from .errors import ApiFailure
from .models import (
    AboutItem,
    ActionPhrase,
    AuthoringFinding,
    CampaignDraft,
    CampaignView,
    CharacterPreview,
    DraftRef,
    EditorCampaign,
    GenerateRequest,
    NpcLifeRequest,
    PreviewView,
    RuleCycle,
    RulePhrase,
    RulesView,
    RuleTrialRequest,
    RuleTrialView,
    SystemInfo,
    ValidationIssue,
    ValidationReport,
)
from .settings_store import SettingsStore
from .storage import Storage

MAX_EDITOR_BODY = 512 * 1024
LOOPBACK_NAMES = frozenset({"localhost", "127.0.0.1", "::1"})
MAX_ID = 64
CAMPAIGN_ID = ID_REGEX  # o id vira nome de arquivo: o mesmo slug do esquema, conferido por inteiro


# Quem põe um proxy ou túnel na frente do servidor faz todo pedido parecer local: esses cabeçalhos o denunciam.
FORWARDING_HEADERS = (
    "Forwarded",
    "X-Forwarded-For",
    "X-Forwarded-Host",
    "X-Forwarded-Proto",
    "X-Real-IP",
)


def is_loopback(host: str) -> bool:
    """O endereço de escuta é só desta máquina (``127.0.0.1``, ``::1`` ou ``localhost``)."""
    return host.strip().lower() in LOOPBACK_NAMES


def peer_is_local(address: str) -> bool:
    """O endereço de quem se conectou (ou em que o servidor escuta) é desta máquina.

    Vale ``127.0.0.0/8`` e ``::1``, inclusive o IPv4 mapeado em IPv6 (``::ffff:127.0.0.1``). O endereço da
    própria rede (``192.168.x.x``) não vale, mesmo sendo desta máquina: abra o app por ``localhost``.
    """
    try:
        ip = ipaddress.ip_address(address.split("%", 1)[0])  # sem o escopo de ``fe80::1%eth0``
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_loopback


def host_allowed(header: str | None, port: int) -> bool:
    """O cabeçalho ``Host`` é um nome local com a porta do servidor (contra DNS rebinding)."""
    if not header:
        return False
    value = header.strip().lower()
    if value.startswith("["):  # [::1]:porta
        name, _, rest = value[1:].partition("]")
        given = rest[1:] if rest.startswith(":") else ""
        valid_rest = rest == "" or rest.startswith(":")
    else:
        name, _, given = value.partition(":")
        valid_rest = True
    if not valid_rest or name not in LOOPBACK_NAMES:
        return False
    if given == "":
        return port == 80
    return given.isascii() and given.isdigit() and int(given) == port


def origin_allowed(origin: str | None, host_header: str | None) -> bool:
    """Sem ``Origin`` vale (cliente que não é navegador); com ele, precisa ser o próprio servidor (contra CSRF)."""
    if origin is None:
        return True
    return (
        host_header is not None
        and origin.strip().lower() == f"http://{host_header.strip().lower()}"
    )


def _about(refs: tuple[ItemRef, ...]) -> list[AboutItem]:
    return [AboutItem(kind=r.kind, id=r.id) for r in refs]


class EditorService:
    """As operações do editor sobre a pasta de campanhas, sem HTTP."""

    def __init__(
        self,
        catalog: Catalog,
        storage: Storage,
        settings: SettingsStore | None = None,
        *,
        connect: Callable[[LlmConfig], ChatClient] = connect_llm,
    ) -> None:
        self._connect = connect
        self._generating = (
            threading.Lock()
        )  # uma geração por vez: cada uma é uma chamada longa ao LLM
        self.catalog = catalog
        self.storage = storage
        self.settings = settings  # a configuração do LLM da máquina; sem ela, as rotas dela são 404
        self.root = catalog.root
        self.tables = EditorTables(
            catalog, storage
        )  # as mesas de uma campanha: listar, arquivar, reemitir o anfitrião
        self.drafts = CampaignDrafts(  # o que se escreve antes de finalizar
            catalog, storage, lambda data: len(self.validate(data).errors)
        )
        self._write_lock = (
            threading.Lock()
        )  # create e update: checar, gravar e registrar sem outro editor no meio

    # --- leitura -----------------------------------------------------------------

    def list_campaigns(self) -> list[EditorCampaign]:
        """As campanhas da pasta, marcando as que alguma mesa já usa."""
        used = self.storage.campaigns_in_use()
        out = []
        for summary in self.catalog.summaries():
            path = self.catalog.path(summary.id)
            if path is not None:
                out.append(
                    EditorCampaign(
                        id=summary.id,
                        title=summary.title,
                        writable=self.catalog.relative(path) not in used,
                        version=version_of(self.catalog, summary.id),
                    )
                )
        return out

    def get_campaign(self, campaign_id: str) -> Campaign:
        """A campanha inteira, lida do arquivo."""
        path = self._known_path(campaign_id)
        try:
            return load_campaign(path.read_text(encoding="utf-8"))
        except (OSError, ValueError, CampaignIntegrityError) as exc:
            raise ApiFailure(
                409, "campaign_unreadable", f"não foi possível ler a campanha '{campaign_id}'"
            ) from exc

    def systems(self) -> list[SystemInfo]:
        """Os sistemas de regras que uma campanha pode citar."""
        out = []
        for rules_id in rules_ids(self.root):
            try:
                out.append(SystemInfo(id=rules_id, name=load_rules_by_id(rules_id, self.root).name))
            except GameError:
                continue  # sistema do autor com erro: o validador da campanha explica quando ele for citado
        return out

    def system(self, rules_id: str) -> RulesView:
        """As regras de um sistema (habilidades, dificuldades...) para montar condições."""
        if not CAMPAIGN_ID.fullmatch(rules_id) or len(rules_id) > MAX_ID:
            raise ApiFailure(404, "not_found", "sistema desconhecido")
        try:
            rules = load_rules_by_id(rules_id, self.root)
            return RulesView.of(rules, rules.resources)
        except GameError:
            raise ApiFailure(404, "not_found", "sistema desconhecido") from None

    # --- validação ---------------------------------------------------------------

    def validate(self, data: dict[str, Any]) -> ValidationReport:
        """Confere a campanha como o servidor a confere ao carregar uma mesa, em português."""
        report, _, _ = self._check(data)
        return report

    def _check(self, data: dict[str, Any]) -> tuple[ValidationReport, Campaign | None, Any]:
        result = check_campaign_data(data, self.root)
        errors = [
            ValidationIssue(
                path=i.path,
                message=i.message,
                kind=i.kind,
                rules=list(i.rules),
                detail=i.detail,
                about=_about(i.about),
            )
            for i in result.errors
        ]
        if result.campaign is not None and len(result.campaign.id) > MAX_ID:
            errors.append(
                ValidationIssue(
                    path="id",
                    message=f"'id' passa de {MAX_ID} caracteres (vira o nome do arquivo)",
                    kind="general",
                    rules=[],
                    detail=f"'id' passa de {MAX_ID} caracteres (vira o nome do arquivo)",
                    about=[],
                )
            )
        findings = [
            AuthoringFinding(level=f.level, text=f.text, about=_about(f.about))
            for f in result.findings
        ]
        phrases: list[RulePhrase] | None = None
        action_lines: list[ActionPhrase] | None = None
        cycles: list[RuleCycle] | None = None
        if result.parsed is not None and result.system is not None:
            phrases = rule_phrases(result.parsed, result.system)
            action_lines = action_phrases(result.parsed, result.system)
            cycles = [
                RuleCycle(rules=list(c.rules), confirmed=c.confirmed)
                for c in campaign_cycles(result.parsed, result.system)
            ]
        report = ValidationReport(
            ok=not errors,
            errors=errors,
            findings=findings,
            rules=phrases,
            cycles=cycles,
            actions=action_lines,
        )
        return report, (result.campaign if not errors else None), result.rules

    def generate(self, request: GenerateRequest) -> CampaignDraft:
        """Um rascunho de campanha a partir de uma ideia, pelo LLM da máquina; não grava nada.

        O texto vai ao servidor do LLM configurado. ``409 llm_disabled`` sem LLM, ``409 draft_busy`` se outra geração
        está rodando, ``502 llm_unavailable`` se o servidor falha e ``422 draft_invalid`` se nem o reparo deixa o
        rascunho válido (a mensagem lista o que faltou, em português).
        """
        config = None if self.settings is None else self.settings.effective()
        if config is None:
            raise ApiFailure(409, "llm_disabled", "não há LLM configurado")
        if not self._generating.acquire(blocking=False):
            raise ApiFailure(409, "draft_busy", "já há uma campanha sendo gerada; espere terminar")
        try:
            draft = draft_campaign(self._connect(config), request.idea, self.root)
        except LlmError:
            raise ApiFailure(
                502, "llm_unavailable", "o servidor de LLM não respondeu direito"
            ) from None
        except DraftInvalidError as exc:
            raise ApiFailure(
                422,
                "draft_invalid",
                "o modelo não montou uma campanha válida: " + "; ".join(exc.problems),
            ) from None
        finally:
            self._generating.release()
        report, campaign, _ = self._check(draft.data)
        if (
            campaign is None
        ):  # a conferência que passou no jogo não costuma falhar aqui (só o id longo demais)
            raise ApiFailure(422, "draft_invalid", "o modelo não montou uma campanha válida")
        return CampaignDraft(campaign=campaign, report=report, repaired=draft.repaired)

    # --- escrita -----------------------------------------------------------------

    def create(self, data: dict[str, Any], *, draft: DraftRef | None = None) -> EditorCampaign:
        """Grava uma campanha nova; o id não pode existir (nem por um pedido simultâneo). ``draft`` deixa de existir."""
        campaign, _ = self._valid(data)
        path = self._path_for(campaign.id)
        with self._write_lock:
            if draft is not None:
                self.drafts.check(draft, campaign_id=None)
            saved = self._write(campaign, path, replace=False)
        self._finish_draft(draft)
        return saved

    def update(
        self,
        campaign_id: str,
        data: dict[str, Any],
        *,
        base_version: str | None = None,
        draft: DraftRef | None = None,
        replace_newer: bool = False,
    ) -> EditorCampaign:
        """Regrava uma campanha que nenhuma mesa usa; o id não muda. ``draft``, o rascunho dela, deixa de existir.

        Se ela foi finalizada de novo depois de ``base_version``, ``409 campaign_overtaken``, a não ser com ``replace_newer``.
        """
        path = self._known_path(campaign_id)
        campaign, _ = self._valid(data)
        if campaign.id != campaign_id:
            raise ApiFailure(
                409, "campaign_id_changed", "o id de uma campanha não muda: finalize uma cópia"
            )
        with self._write_lock:
            if self.catalog.relative(path) in self.storage.campaigns_in_use():
                raise ApiFailure(
                    409,
                    "campaign_in_use",
                    "esta campanha já tem mesa e é relida por ela: finalize uma cópia com outro id",
                )
            if (
                base_version is not None
                and not replace_newer
                and base_version != version_of(self.catalog, campaign_id)
            ):
                raise ApiFailure(
                    409,
                    "campaign_overtaken",
                    "a campanha foi finalizada de novo depois da versão que você abriu",
                )
            if draft is not None:
                self.drafts.check(draft, campaign_id=campaign_id)
            saved = self._write(campaign, path, replace=True)
        self._finish_draft(draft)
        return saved

    def _finish_draft(self, draft: DraftRef | None) -> None:
        """Apaga o rascunho finalizado. A campanha já está gravada: se o banco falhar agora, só sobra um rascunho na lista."""
        if draft is None:
            return
        try:
            self.drafts.finish(draft)
        except (StorageBusy, SQLAlchemyError) as exc:
            print(
                f"aviso: a campanha foi gravada, mas o rascunho {draft.id} ficou na lista ({type(exc).__name__}).",
                file=sys.stderr,
            )

    def _valid(self, data: dict[str, Any]) -> tuple[Campaign, Any]:
        report, campaign, rules = self._check(data)
        if campaign is None:
            raise ApiFailure(
                422,
                "campaign_invalid",
                f"a campanha tem {len(report.errors)} erro(s); corrija antes de finalizar",
            )
        return campaign, rules

    def _write(self, campaign: Campaign, path: Path, *, replace: bool) -> EditorCampaign:
        """Grava num temporário da mesma pasta e troca de uma vez; sem ``replace``, falha se o arquivo já existe."""
        # Lido antes de gravar: ocupado aqui, a pessoa tenta de novo sem nada ter mudado.
        writable = self.catalog.relative(path) not in self.storage.campaigns_in_use()
        try:
            text = json.dumps(campaign.model_dump(mode="json"), ensure_ascii=False, indent=2) + "\n"
            payload = text.encode("utf-8")
        except (ValueError, UnicodeError):
            raise ApiFailure(
                422, "campaign_invalid", "a campanha tem caracteres que não podem ser gravados"
            ) from None
        temp: Path | None = None
        try:
            handle, temp_name = tempfile.mkstemp(dir=self.root, prefix=".editor-", suffix=".tmp")
            temp = Path(temp_name)
            with os.fdopen(handle, "wb") as out:
                out.write(payload)
            if path.exists():
                shutil.copymode(
                    path, temp
                )  # mkstemp cria 0600: o arquivo regravado mantém a permissão que tinha
            else:
                temp.chmod(0o644)
            if replace:
                os.replace(temp, path)
            else:
                os.link(
                    temp, path
                )  # falha se já existe: dois pedidos com o mesmo id não se sobrescrevem
        except FileExistsError:
            raise ApiFailure(
                409, "campaign_exists", f"já existe uma campanha '{campaign.id}'; escolha outro id"
            ) from None
        except OSError as exc:
            raise ApiFailure(500, "internal", "não foi possível gravar a campanha") from exc
        finally:
            if temp is not None:
                temp.unlink(missing_ok=True)
        try:
            self.catalog.register(path)
        except (CatalogError, OSError) as exc:
            raise ApiFailure(
                500,
                "internal",
                "a campanha foi gravada, mas o catálogo não a leu; reinicie o servidor",
            ) from exc
        return EditorCampaign(
            id=campaign.id,
            title=campaign.title,
            writable=writable,
            version=version_of(self.catalog, campaign.id),
        )

    # --- prévia ------------------------------------------------------------------

    def preview(self, data: dict[str, Any]) -> PreviewView:
        """O que o jogador e o LLM veem desta campanha; não grava nada."""
        campaign, rules = self._valid(data)
        contexts = preview_contexts(campaign, rules)
        return PreviewView(
            player=CampaignView.of(campaign, contexts.state),
            llm=_pretty(contexts.llm),
            llm_secrets=_pretty(contexts.llm_secrets),
            copilot_chars=contexts.copilot_chars,
            copilot_limit=contexts.copilot_limit,
            rules=rule_phrases(campaign, rules),
        )

    def try_rule(self, request: RuleTrialRequest) -> RuleTrialView:
        """Testa uma regra da campanha com o motor de verdade, numa situação de exemplo; não grava nada."""
        campaign, rules = self._valid(request.campaign)
        try:
            trial = try_rule(
                campaign, rules, request.rule_id, adjust=request.adjust, seed=request.seed
            )
        except UnknownRuleError as exc:
            raise ApiFailure(422, "command_refused", str(exc)) from None
        return RuleTrialView.model_validate(asdict(trial))

    def npc_life(self, request: NpcLifeRequest) -> CharacterPreview:
        """A vida máxima que o sistema de regras da campanha daria a um NPC com estes atributos e recursos.

        ``None`` se a fórmula sorteia. Atributo ou recurso fora do sistema é recusado como na criação do estado.
        """
        campaign, rules = self._valid(request.campaign)
        try:
            max_hp = preview_max_hp(
                campaign, rules, request.attributes, resources=request.resources, who="npc"
            )
        except EngineError as exc:
            raise ApiFailure(422, "command_refused", str(exc)) from None
        return CharacterPreview(max_hp=max_hp)

    # --- caminho -----------------------------------------------------------------

    def _path_for(self, campaign_id: str) -> Path:
        """``<pasta>/<id>.json`` para um id em forma de slug; qualquer outra coisa é recusada."""
        if not CAMPAIGN_ID.fullmatch(campaign_id) or len(campaign_id) > MAX_ID:
            raise ApiFailure(404, "not_found", "campanha desconhecida")
        path = (self.root / f"{campaign_id}.json").resolve()
        if path.parent != self.root:
            raise ApiFailure(404, "not_found", "campanha desconhecida")
        return path

    def _known_path(self, campaign_id: str) -> Path:
        self._path_for(campaign_id)  # recusa o que não é slug antes de olhar o catálogo
        path = self.catalog.path(campaign_id)
        if path is None:
            raise ApiFailure(404, "not_found", "campanha desconhecida")
        return path


def _pretty(context: dict[str, Any]) -> str:
    return json.dumps(context, ensure_ascii=False, indent=2)


def action_phrases(campaign: Campaign, rules: RuleSystem) -> list[ActionPhrase]:
    """As ações do sistema e da campanha em frases (as do sistema primeiro, como ``all_actions``)."""
    say = Phrases(campaign, rules)
    return [
        ActionPhrase(id=a.id, name=a.name, origin=origin, phrase=say.action(a))
        for origin, group in (("system", rules.actions), ("campaign", campaign.actions))
        for a in group
    ]


def rule_phrases(campaign: Campaign, rules: RuleSystem) -> list[RulePhrase]:
    """As regras do sistema e da campanha em frases, na ordem do motor (as do sistema primeiro, como ``all_rules``).

    A origem vem da lista em que a regra está, não do id: com um id repetido (erro que a conferência acusa), a frase
    de cada uma continua com a sua origem.
    """
    say = Phrases(campaign, rules)
    return [
        RulePhrase(id=r.id, name=r.name, origin=origin, phrase=say.rule(r))
        for origin, group in (("system", rules.rules), ("campaign", campaign.rules))
        for r in group
    ]
