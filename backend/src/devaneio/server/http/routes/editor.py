"""As rotas do editor, que só atendem a própria máquina (a guarda fica no ``perimeter``)."""

from __future__ import annotations

from typing import Annotated

from fastapi import Query

from devaneio.schema import Campaign

from ...editor import MAX_EDITOR_BODY
from ...models import (
    ArchivedLog,
    ArchivedTable,
    CampaignDraft,
    CharacterPreview,
    DraftCreate,
    DraftDeleted,
    DraftSave,
    DraftSummary,
    EditorCampaign,
    EditorTable,
    EditorTableClosed,
    GenerateRequest,
    HostAccess,
    LlmSettingsUpdate,
    LlmSettingsView,
    LlmTestResult,
    NpcLifeRequest,
    PreviewView,
    RulesView,
    RuleTrialRequest,
    RuleTrialView,
    SavedDraft,
    SaveRequest,
    SystemInfo,
    ValidateRequest,
    ValidationReport,
)
from .common import CampaignId, DraftId, Editor, Index, Settings, SystemId, TableId, fails, router
from .failures import (
    BAD_BODY,
    EDITOR_CAMPAIGNS,
    EDITOR_DRAFTS,
    EDITOR_LLM,
    EDITOR_SYSTEMS,
    EDITOR_TABLES,
    INVALID,
    NO_ARCHIVED,
    NO_CAMPAIGN,
    NO_CAMPAIGN_OR_DRAFT,
    NO_CAMPAIGN_TABLES,
    NO_DRAFT,
    NO_TABLE,
    NOT_LOCAL,
    UNREADABLE,
    UNSTORABLE,
    Failure,
)

editors = router("local", limit=MAX_EDITOR_BODY)
settings_editors = router("local")
ROUTERS = (
    editors,
    settings_editors,
)


@editors.get("/editor/campaigns", tags=[EDITOR_CAMPAIGNS], responses=fails(NOT_LOCAL))
def editor_campaigns(editor: Editor) -> list[EditorCampaign]:
    """Lista as campanhas do editor."""
    return editor.list_campaigns()


@editors.post(
    "/editor/campaigns",
    tags=[EDITOR_CAMPAIGNS],
    status_code=201,
    responses=fails(
        BAD_BODY,
        NOT_LOCAL,
        Failure(
            409,
            "`campaign_exists` (já há uma campanha com esse id) ou `draft_changed` (outra aba salvou o rascunho)",
        ),
        INVALID,
    ),
)
def editor_create(body: SaveRequest, editor: Editor) -> EditorCampaign:
    """Cria uma campanha.

    Com `draft`, o rascunho de que ela veio deixa de existir.
    """
    return editor.create(body.campaign, draft=body.draft)


@editors.get(
    "/editor/campaigns/{campaign_id}",
    tags=[EDITOR_CAMPAIGNS],
    responses=fails(NOT_LOCAL, NO_CAMPAIGN, Failure(409, "`campaign_unreadable`")),
)
def editor_get(campaign_id: CampaignId, editor: Editor) -> Campaign:
    """A campanha inteira."""
    return editor.get_campaign(campaign_id)


@editors.put(
    "/editor/campaigns/{campaign_id}",
    tags=[EDITOR_CAMPAIGNS],
    responses=fails(
        BAD_BODY,
        NOT_LOCAL,
        NO_CAMPAIGN_OR_DRAFT,
        Failure(
            409,
            "`campaign_id_changed`, `campaign_in_use`, `campaign_unreadable`, `campaign_overtaken` (finalizada de "
            "novo depois de `base_version`: confirme com `replace_newer`) ou `draft_changed` (outra aba salvou "
            "o rascunho)",
        ),
        INVALID,
    ),
)
def editor_update(campaign_id: CampaignId, body: SaveRequest, editor: Editor) -> EditorCampaign:
    """Grava uma campanha existente.

    Com `base_version`, só substitui a versão de que a tela partiu. Com `draft`, o rascunho de que ela veio deixa de existir.
    """
    return editor.update(
        campaign_id,
        body.campaign,
        base_version=body.base_version,
        draft=body.draft,
        replace_newer=body.replace_newer,
    )


@editors.get("/editor/drafts", tags=[EDITOR_DRAFTS], responses=fails(NOT_LOCAL))
def editor_drafts(editor: Editor) -> list[DraftSummary]:
    """Rascunhos de campanha, o mais recente primeiro."""
    return editor.drafts.list()


@editors.post(
    "/editor/drafts",
    tags=[EDITOR_DRAFTS],
    status_code=201,
    responses=fails(
        BAD_BODY,
        NOT_LOCAL,
        NO_CAMPAIGN,
        Failure(
            409,
            "`draft_exists` (a campanha já tem um), `draft_limit` (rascunhos demais) ou `draft_changed` (esse `id` "
            "já foi salvo de novo)",
        ),
        UNSTORABLE,
    ),
)
def editor_draft_create(body: DraftCreate, editor: Editor) -> DraftSummary:
    """Começa um rascunho.

    A campanha pode ter erros. O rascunho não aparece no catálogo nem chega às mesas.
    """
    return editor.drafts.create(
        body.campaign,
        campaign_id=body.campaign_id,
        base_version=body.base_version,
        draft_id=body.id,
    )


@editors.get(
    "/editor/drafts/{draft_id}",
    tags=[EDITOR_DRAFTS],
    responses=fails(NOT_LOCAL, NO_DRAFT, Failure(409, "`draft_unreadable`")),
)
def editor_draft_get(draft_id: DraftId, editor: Editor) -> SavedDraft:
    """O rascunho inteiro, para continuar."""
    return editor.drafts.read(draft_id)


@editors.put(
    "/editor/drafts/{draft_id}",
    tags=[EDITOR_DRAFTS],
    responses=fails(
        BAD_BODY,
        NOT_LOCAL,
        NO_DRAFT,
        Failure(409, "`draft_changed`: outra aba o salvou depois; leia de novo"),
        UNSTORABLE,
    ),
)
def editor_draft_save(draft_id: DraftId, body: DraftSave, editor: Editor) -> DraftSummary:
    """Salva o rascunho por cima."""
    return editor.drafts.save(draft_id, body.campaign, revision=body.revision)


@editors.delete(
    "/editor/drafts/{draft_id}",
    tags=[EDITOR_DRAFTS],
    responses=fails(
        Failure(400, "`bad_request`: `revision` inválida"),
        NOT_LOCAL,
        NO_DRAFT,
        Failure(409, "`draft_changed`: outra aba o salvou depois de `revision`"),
    ),
)
def editor_draft_delete(
    draft_id: DraftId,
    editor: Editor,
    revision: Annotated[Index | None, Query(description="só apaga se for a última")] = None,
) -> DraftDeleted:
    """Apaga um rascunho.

    Definitivo: não há como desfazer. Com `revision`, só apaga o que a tela viu. A campanha finalizada, se há uma, continua como está.
    """
    return editor.drafts.delete(draft_id, revision=revision)


@editors.post("/editor/validate", tags=[EDITOR_CAMPAIGNS], responses=fails(BAD_BODY, NOT_LOCAL))
def editor_validate(body: ValidateRequest, editor: Editor) -> ValidationReport:
    """Valida uma campanha sem gravar."""
    return editor.validate(body.campaign)


@editors.post(
    "/editor/generate",
    tags=[EDITOR_CAMPAIGNS],
    responses=fails(
        BAD_BODY,
        NOT_LOCAL,
        Failure(
            409, "`llm_disabled` (sem LLM configurado) ou `draft_busy` (outra geração em curso)"
        ),
        Failure(
            422,
            "`draft_invalid`: o modelo não montou uma campanha válida, nem depois do reparo",
        ),
        Failure(502, "`llm_unavailable`: o servidor de LLM falhou"),
    ),
)
def editor_generate(body: GenerateRequest, editor: Editor) -> CampaignDraft:
    """Gera um rascunho de campanha com o LLM, sem gravar.

    O texto da ideia vai para o servidor do LLM configurado. Uma chamada e, se a campanha não passar na
    validação, um reparo com os problemas em português. O modelo só escreve locais, facções, NPCs, marcos e
    fatos; regras, conversas e itens ficam de fora. O resultado não é gravado: o editor o abre e o mestre grava.
    """
    return editor.generate(body)


@editors.post("/editor/preview", tags=[EDITOR_CAMPAIGNS], responses=fails(BAD_BODY, NOT_LOCAL))
def editor_preview(body: ValidateRequest, editor: Editor) -> PreviewView:
    """Prévia do que a campanha mostra."""
    return editor.preview(body.campaign)


@editors.post(
    "/editor/rule-trial",
    tags=[EDITOR_CAMPAIGNS],
    responses=fails(
        BAD_BODY,
        NOT_LOCAL,
        Failure(
            422,
            "`campaign_invalid` (a campanha tem erros) ou `command_refused` (a regra não é desta campanha)",
        ),
    ),
)
def editor_rule_trial(body: RuleTrialRequest, editor: Editor) -> RuleTrialView:
    """Testa uma regra sem abrir uma mesa.

    Parte do começo da campanha, com um personagem de exemplo, faz acontecer o evento do gatilho e roda as regras, os
    marcos e os fatos como a mesa. Não grava nada. `knobs` diz o que dá para ajustar; mande em `adjust` só o que a
    pessoa mudou. Um evento que a campanha não deixa acontecer não é erro: vem explicado em `problem`.
    """
    return editor.try_rule(body)


@editors.post(
    "/editor/npc-life",
    tags=[EDITOR_CAMPAIGNS],
    responses=fails(
        BAD_BODY,
        NOT_LOCAL,
        Failure(
            422,
            "`campaign_invalid` (a campanha tem erros) ou `command_refused` (atributo ou recurso "
            "fora do sistema ou dos limites)",
        ),
    ),
)
def editor_npc_life(body: NpcLifeRequest, editor: Editor) -> CharacterPreview:
    """Vida que o sistema daria a um NPC.

    Não grava nada. `max_hp` é `null` quando a fórmula de vida do sistema tem dados: o valor sai de um sorteio
    ao criar o estado da mesa.
    """
    return editor.npc_life(body)


@editors.get(
    "/editor/campaigns/{campaign_id}/tables",
    tags=[EDITOR_TABLES],
    responses=fails(NOT_LOCAL, NO_CAMPAIGN_TABLES),
)
def editor_tables(campaign_id: CampaignId, editor: Editor) -> list[EditorTable]:
    """Mesas de uma campanha."""
    return editor.tables.list_for(campaign_id)


@editors.delete(
    "/editor/tables/{table_id}", tags=[EDITOR_TABLES], responses=fails(NOT_LOCAL, NO_TABLE)
)
def editor_archive_table(table_id: TableId, editor: Editor) -> EditorTableClosed:
    """Arquiva uma mesa.

    Não apaga: o estado e o log ficam, e a mesa pode voltar.
    """
    return editor.tables.archive(table_id)


@editors.get(
    "/editor/campaigns/{campaign_id}/archived-tables",
    tags=[EDITOR_TABLES],
    responses=fails(NOT_LOCAL, NO_CAMPAIGN_TABLES),
)
def editor_archived_tables(campaign_id: CampaignId, editor: Editor) -> list[ArchivedTable]:
    """Mesas arquivadas de uma campanha."""
    return editor.tables.list_archived(campaign_id)


@editors.post(
    "/editor/archived-tables/{table_id}/restore",
    tags=[EDITOR_TABLES],
    responses=fails(NOT_LOCAL, NO_ARCHIVED, UNREADABLE, Failure(409, "`table_limit`")),
)
def editor_restore_table(table_id: TableId, editor: Editor) -> EditorTable:
    """Traz uma mesa arquivada de volta.

    Com os mesmos tokens e convite.
    """
    return editor.tables.restore(table_id)


@editors.get(
    "/editor/archived-tables/{table_id}/log",
    tags=[EDITOR_TABLES],
    responses=fails(NOT_LOCAL, NO_ARCHIVED),
)
def editor_table_history(table_id: TableId, editor: Editor) -> ArchivedLog:
    """O log inteiro de uma mesa arquivada."""
    return editor.tables.history(table_id)


@editors.delete(
    "/editor/archived-tables/{table_id}",
    tags=[EDITOR_TABLES],
    responses=fails(NOT_LOCAL, NO_ARCHIVED),
)
def editor_purge_table(table_id: TableId, editor: Editor) -> EditorTableClosed:
    """Apaga de vez uma mesa arquivada.

    Definitivo: não há como desfazer.
    """
    return editor.tables.purge(table_id)


@editors.post(
    "/editor/tables/{table_id}/host-access",
    tags=[EDITOR_TABLES],
    responses=fails(NOT_LOCAL, NO_TABLE, UNREADABLE),
)
def editor_host_access(table_id: TableId, editor: Editor) -> HostAccess:
    """Novo acesso de anfitrião para uma mesa."""
    return editor.tables.host_access(table_id)


@settings_editors.get("/editor/settings/llm", tags=[EDITOR_LLM], responses=fails(NOT_LOCAL))
def editor_llm_get(settings: Settings) -> LlmSettingsView:
    """Como o mestre de IA está configurado.

    A chave nunca volta: só `key_set` diz se há uma.
    """
    return settings.view()


@settings_editors.put(
    "/editor/settings/llm",
    tags=[EDITOR_LLM],
    responses=fails(
        BAD_BODY, NOT_LOCAL, Failure(422, "`invalid_settings`: endereço ou valor recusado")
    ),
)
def editor_llm_put(body: LlmSettingsUpdate, settings: Settings) -> LlmSettingsView:
    """Grava a configuração do mestre de IA.

    `api_key` ausente mantém a atual.
    """
    return settings.save(body)


@settings_editors.delete("/editor/settings/llm", tags=[EDITOR_LLM], responses=fails(NOT_LOCAL))
def editor_llm_clear(settings: Settings) -> LlmSettingsView:
    """Apaga o que a tela guardou, chave inclusive.

    Volta ao ambiente do servidor, se houver.
    """
    return settings.clear()


@settings_editors.delete("/editor/settings/llm/key", tags=[EDITOR_LLM], responses=fails(NOT_LOCAL))
def editor_llm_clear_key(settings: Settings) -> LlmSettingsView:
    """Apaga só a chave."""
    return settings.clear_key()


@settings_editors.post("/editor/settings/llm/test", tags=[EDITOR_LLM], responses=fails(NOT_LOCAL))
def editor_llm_test(settings: Settings) -> LlmTestResult:
    """Faz uma chamada curta ao LLM em uso.

    A resposta é uma frase fixa, nunca o corpo do servidor nem o endereço.
    """
    return settings.test()


@editors.get("/editor/systems", tags=[EDITOR_SYSTEMS], responses=fails(NOT_LOCAL))
def editor_systems(editor: Editor) -> list[SystemInfo]:
    """Lista os sistemas de regras."""
    return editor.systems()


@editors.get(
    "/editor/systems/{system_id}",
    tags=[EDITOR_SYSTEMS],
    responses=fails(NOT_LOCAL, Failure(404, "`not_found`: sistema desconhecido")),
)
def editor_system(system_id: SystemId, editor: Editor) -> RulesView:
    """O catálogo de um sistema."""
    return editor.system(system_id)
