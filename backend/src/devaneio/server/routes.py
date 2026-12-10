"""A tabela das rotas da API: a única lista do que o servidor atende.

O roteador (``http.py``) e o documento OpenAPI (``openapi.py``) leem esta tabela, então rota, método, quem pode
chamar, corpo e resposta nunca ficam em dois lugares. Aqui só há dados: nada importa o servidor HTTP.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel

from devaneio.schema import Campaign

from .models import (
    AcceptInviteRequest,
    AccountStarted,
    AccountView,
    ArchivedLog,
    ArchivedTable,
    BookView,
    CampaignSummary,
    CampaignView,
    CharacterPreview,
    CharacterPreviewRequest,
    ChatMessageView,
    ChatRequest,
    ChatView,
    CommandRequest,
    CommandResult,
    ConversationView,
    CopilotAnswer,
    CopilotRequest,
    CreateTableRequest,
    Done,
    EditorCampaign,
    EditorTable,
    EditorTableClosed,
    EventsView,
    FriendRequest,
    FriendsList,
    HostAccess,
    InventoryEdit,
    InvitePreview,
    InvitePreviewRequest,
    InviteRequest,
    InviteView,
    JoinRequest,
    LifecycleRequest,
    LlmSettingsUpdate,
    LlmSettingsView,
    LlmTestResult,
    LoginRequest,
    MyTable,
    PasswordChange,
    PasswordConfirm,
    PreviewView,
    RecoverRequest,
    RecoveryCode,
    RenameRequest,
    RulesView,
    SaveRequest,
    SayRequest,
    SayResult,
    SessionView,
    SheetEdit,
    SignupRequest,
    SystemInfo,
    TableCreated,
    TableInviteView,
    TableJoined,
    TableView,
    TalkRequest,
    TalkResult,
    ValidateRequest,
    ValidationReport,
)

type Access = Literal["public", "bearer", "host", "local", "account"]
"""Quem chama: ``public`` sem token; ``bearer`` jogador ou anfitrião; ``host`` só o anfitrião; ``local`` só a própria máquina; ``account`` quem tem sessão de conta (cookie)."""


@dataclass(frozen=True)
class ListOf:
    """A resposta é uma lista de ``item``."""

    item: type[BaseModel]


@dataclass(frozen=True)
class OneOf:
    """A resposta é um dos ``options``, conforme quem pergunta."""

    options: tuple[type[BaseModel], ...]


type Body = type[BaseModel] | ListOf | OneOf


@dataclass(frozen=True)
class Query:
    """Um parâmetro de query inteiro."""

    name: str
    description: str
    minimum: int = 0
    maximum: int | None = None


@dataclass(frozen=True)
class Failure:
    """Um erro que a rota pode devolver, com o código estável e o motivo."""

    status: int
    meaning: str


@dataclass(frozen=True)
class Endpoint:
    """Uma rota: o que o roteador atende e o que a documentação conta dela."""

    method: str
    path: str  # com parâmetros entre chaves: /tables/{table_id}
    handler: str  # nome do método de Handler que atende a rota
    tag: str
    summary: str
    access: Access
    response: Body
    status: int = 200
    request: type[BaseModel] | None = None
    query: tuple[Query, ...] = ()
    failures: tuple[Failure, ...] = ()
    notes: str = ""

    @property
    def pattern(self) -> re.Pattern[str]:
        """A expressão que reconhece o caminho: cada ``{nome}`` casa um segmento inteiro."""
        return re.compile("^" + re.sub(r"\{\w+\}", "([^/]+)", self.path) + "$")


_BAD_BODY = Failure(400, "`bad_request`: corpo inválido")
_NO_TABLE = Failure(404, "`table_not_found`: mesa inexistente")
_STALE = Failure(409, "`stale_revision`: a revisão do cliente ficou velha, leia de novo")
_NO_ACTION = Failure(409, "`paused`, `ended` ou `not_started`: a fase da mesa não permite")
_UNREADABLE = Failure(409, "`table_unreadable`: a mesa não pôde ser lida")
_NOT_LOCAL = Failure(404, "`not_found`: fora da própria máquina, ou servidor sem editor")
_NO_CAMPAIGN = Failure(404, "`not_found`: campanha desconhecida")
_NO_CAMPAIGN_TABLES = Failure(404, "`campaign_not_found`: campanha inexistente")
_INVALID = Failure(422, "`campaign_invalid`: a campanha tem erros; corrija antes de salvar")
_NO_ARCHIVED = Failure(404, "`table_not_found`: mesa arquivada inexistente")
_SECURE = Failure(
    403,
    "`https_required`: conta só em conexão segura (HTTPS por proxy declarado, ou o próprio localhost); "
    "`csrf`: falta o cabeçalho `X-Devaneio: 1` num pedido que muda algo; "
    "`origin_not_allowed`: o `Origin` não é o do próprio servidor",
)
_NO_SESSION = Failure(401, "`unauthorized`: sem sessão (cookie ausente, vencido ou revogado)")
_BAD_CREDENTIALS = Failure(
    401, "`invalid_credentials`: usuário ou senha incorretos (a mesma resposta para os dois)"
)
_RATE = Failure(
    429,
    "`rate_limited`: tentativas demais, espere o `Retry-After`; `busy`: o servidor está conferindo outras senhas",
)
_BAD_PASSWORD = Failure(
    422, "`bad_password`: a senha precisa ter de 8 a 128 caracteres, sem controle nem invisíveis"
)

_ACCOUNT = "Conta"
_CATALOG = "Catálogo"
_TABLE = "Mesa"
_PLAY = "Jogo"
_HOST = "Anfitrião"
_INVITE_HOST_FAILURES = (
    _NO_TABLE,
    Failure(401, "`unauthorized`: sem credencial de jogador da mesa"),
    Failure(
        403,
        "`forbidden` (não é o anfitrião) ou `account_required` (o anfitrião não está com a conta)",
    ),
)
_EDITOR_CAMPAIGNS = "Editor: campanhas"
_EDITOR_TABLES = "Editor: mesas"
_EDITOR_SYSTEMS = "Editor: sistemas de regras"
_EDITOR_LLM = "Editor: mestre de IA"

ENDPOINTS: tuple[Endpoint, ...] = (
    Endpoint(
        "GET",
        "/campaigns",
        "_campaigns",
        _CATALOG,
        "Lista as campanhas do catálogo",
        "public",
        ListOf(CampaignSummary),
    ),
    Endpoint(
        "POST",
        "/tables",
        "_create_table",
        _TABLE,
        "Cria uma mesa",
        "public",
        TableCreated,
        status=201,
        request=CreateTableRequest,
        failures=(
            _BAD_BODY,
            Failure(404, "`campaign_not_found`: campanha fora do catálogo"),
            Failure(409, "`table_limit`: o servidor já tem o máximo de mesas"),
        ),
        notes="O token do anfitrião só aparece nesta resposta.",
    ),
    Endpoint(
        "GET",
        "/tables/{table_id}",
        "_get_table",
        _TABLE,
        "A mesa, para quem está nela",
        "bearer",
        TableView,
        failures=(_NO_TABLE,),
    ),
    Endpoint(
        "GET",
        "/tables/{table_id}/campaign",
        "_get_campaign",
        _TABLE,
        "A campanha da mesa",
        "bearer",
        OneOf((Campaign, CampaignView)),
        failures=(_NO_TABLE,),
        notes="O anfitrião recebe a campanha inteira; o jogador, só o que o `olhar` mostra.",
    ),
    Endpoint(
        "GET",
        "/tables/{table_id}/book",
        "_get_book",
        _TABLE,
        "O Livro da mesa",
        "bearer",
        BookView,
        failures=(_NO_TABLE,),
        notes="O que o grupo já conheceu: locais, NPCs, marcos iniciados e fatos revelados. Igual para o anfitrião e para o jogador; sem notas privadas, facções, disposição, saídas nem nada que ainda não se conheça.",
    ),
    Endpoint(
        "GET",
        "/tables/{table_id}/npcs/{npc_id}/conversation",
        "_get_conversation",
        _TABLE,
        "A conversa do grupo com um NPC",
        "bearer",
        ConversationView,
        failures=(
            _NO_TABLE,
            Failure(404, "`npc_not_found`: o NPC não existe ou o grupo ainda não o conheceu"),
        ),
        notes="Pública ao grupo: igual para o anfitrião e para o jogador. Traz os tópicos abertos agora (só os de fala escrita, sem o texto) e as últimas 50 trocas. O jogador só lê a de um NPC que o Livro mostra; o anfitrião, a de qualquer um da campanha.",
    ),
    Endpoint(
        "GET",
        "/tables/{table_id}/rules",
        "_get_rules",
        _TABLE,
        "O catálogo do sistema de regras",
        "bearer",
        RulesView,
        failures=(_NO_TABLE,),
        notes="Serve para montar botões e o formulário de personagem; recursos do anfitrião não vão ao jogador.",
    ),
    Endpoint(
        "POST",
        "/tables/{table_id}/preview",
        "_preview_invite",
        _TABLE,
        "Mostra para onde um convite leva",
        "public",
        InvitePreview,
        request=InvitePreviewRequest,
        failures=(
            _BAD_BODY,
            Failure(401, "`invalid_invite`: convite errado ou mesa inexistente (a mesma resposta)"),
        ),
        notes="Só o nome da mesa. Não consulta o limite de jogadores.",
    ),
    Endpoint(
        "POST",
        "/tables/{table_id}/players",
        "_join_table",
        _TABLE,
        "Entra na mesa com o convite",
        "public",
        TableJoined,
        status=201,
        request=JoinRequest,
        failures=(
            _BAD_BODY,
            Failure(401, "`invalid_invite`: convite errado ou mesa inexistente (a mesma resposta)"),
            Failure(
                409,
                "`table_ended`, `table_full` (8 jogadores), `name_taken` (nome repetido) ou "
                "`account_already_seated` (a conta já tem assento)",
            ),
        ),
        notes=(
            "O token de convidado só aparece nesta resposta. Quem entra com a sessão da conta (cookie) ganha o "
            "assento ligado a ela e `token` vem nulo."
        ),
    ),
    Endpoint(
        "POST",
        "/tables/{table_id}/commands",
        "_command",
        _PLAY,
        "Envia um comando do CLI",
        "bearer",
        CommandResult,
        request=CommandRequest,
        failures=(
            _BAD_BODY,
            _NO_TABLE,
            Failure(
                403,
                "`forbidden` (comando do anfitrião ou personagem alheio) ou `no_character` (ainda sem personagem)",
            ),
            _STALE,
            _NO_ACTION,
            Failure(409, "`already_acted`, `game_over` ou `character_limit`"),
            Failure(
                422,
                "`command_refused` (o motor recusou) ou `actor_required` (diga o personagem: `id: comando`)",
            ),
        ),
        notes="`line` é um comando do CLI, sem `id:` para o seu personagem.",
    ),
    Endpoint(
        "POST",
        "/tables/{table_id}/character-preview",
        "_preview_character",
        _PLAY,
        "A vida que os atributos escolhidos dariam",
        "bearer",
        CharacterPreview,
        request=CharacterPreviewRequest,
        failures=(
            _BAD_BODY,
            _NO_TABLE,
            Failure(422, "`command_refused`: atributo desconhecido ou fora dos limites"),
        ),
        notes="Só calcula: não grava nada nem gasta sorteio. `max_hp` vem vazio quando a fórmula tem dados (a vida é sorteada ao criar). Vale em qualquer fase.",
    ),
    Endpoint(
        "PUT",
        "/tables/{table_id}/characters/{character_id}/sheet",
        "_edit_sheet",
        _PLAY,
        "Grava os campos da ficha do seu personagem",
        "bearer",
        CommandResult,
        request=SheetEdit,
        failures=(
            _BAD_BODY,
            _NO_TABLE,
            Failure(403, "`forbidden`: o personagem não é seu (nem o anfitrião edita o de outro)"),
            Failure(409, "`paused`, `ended` ou `game_over`: a mesa não aceita edição agora"),
            Failure(
                422,
                "`command_refused`: campo que não existe ou que o seu papel não alcança, opção fora da escolha ou texto grande demais",
            ),
        ),
        notes="Só os campos enviados mudam; texto vazio limpa o campo. Gera o evento `character_edited` (sem o valor), exceto se nada mudou. Vale na sala de espera e com a partida rodando.",
    ),
    Endpoint(
        "PUT",
        "/tables/{table_id}/characters/{character_id}/inventory",
        "_edit_inventory",
        _PLAY,
        "Reorganiza o inventário do seu personagem",
        "bearer",
        CommandResult,
        request=InventoryEdit,
        failures=(
            _BAD_BODY,
            _NO_TABLE,
            Failure(403, "`forbidden`: o personagem não é seu (nem o anfitrião edita o de outro)"),
            Failure(409, "`paused`, `ended` ou `game_over`: a mesa não aceita edição agora"),
            Failure(
                422,
                "`command_refused`: mais de 30 itens, item inválido ou arma do sistema que o personagem não tinha",
            ),
        ),
        notes="A lista inteira substitui a atual. Largar item vale; guardar um novo, só se não for arma do sistema. Gera `character_edited`, nunca `item_gained` ou `item_lost` (as regras do autor não disparam).",
    ),
    Endpoint(
        "POST",
        "/tables/{table_id}/say",
        "_say",
        _PLAY,
        "Texto livre: o LLM propõe e o servidor aplica",
        "bearer",
        SayResult,
        request=SayRequest,
        failures=(
            _BAD_BODY,
            _NO_TABLE,
            _STALE,
            _NO_ACTION,
            Failure(409, "`llm_disabled` (sem LLM) ou `say_busy` (já há uma chamada)"),
            Failure(429, "`say_rate_limited`: intervalo mínimo entre textos"),
            Failure(502, "`llm_unavailable`: o servidor de LLM falhou"),
        ),
    ),
    Endpoint(
        "POST",
        "/tables/{table_id}/talk",
        "_talk",
        _PLAY,
        "Conversa livre com um NPC: o LLM escolhe o tópico e dá a voz, o motor decide",
        "bearer",
        TalkResult,
        request=TalkRequest,
        failures=(
            _BAD_BODY,
            _NO_TABLE,
            _STALE,
            _NO_ACTION,
            Failure(
                403, "`no_character` (sem personagem) ou `forbidden` (personagem de outro jogador)"
            ),
            Failure(
                422,
                "`command_refused`: o NPC não está aqui ou não conversa assim, ou `actor_required` (anfitrião com vários personagens)",
            ),
            Failure(
                409,
                "`llm_disabled` (sem LLM), `talk_busy` (já há uma conversa), `already_acted` (o tópico gasta a ação) ou `talk_stale` (o motor não aceita mais a conversa)",
            ),
            Failure(429, "`talk_rate_limited`: intervalo mínimo entre conversas"),
            Failure(502, "`llm_unavailable`: o servidor de LLM falhou"),
        ),
        notes="Só em NPC que conversa livremente (`free` ou `both`). Duas chamadas ao LLM fora do lock da mesa; ao final o motor revalida a conversa no estado de então e só a recusa (`talk_stale`) se ela já não vale. Num tópico com teste a fala do autor é a que vale. Gasta a ação do turno só se o tópico escolhido tem `costs_action`.",
    ),
    Endpoint(
        "GET",
        "/tables/{table_id}/events",
        "_get_events",
        _PLAY,
        "Eventos, falas e chat novos (long-poll)",
        "bearer",
        EventsView,
        query=(
            Query("since", "posição do primeiro evento que falta"),
            Query("since_talk", "`seq` da última fala vista"),
            Query("since_chat", "`seq` da última mensagem de chat vista"),
            Query("wait", "segundos de espera por novidade; sem novidade volta vazio", maximum=30),
        ),
        failures=(Failure(400, "`bad_request`: parâmetro inválido"), _NO_TABLE),
        notes="Com `wait` e nada novo, espera uma gravação da mesa.",
    ),
    Endpoint(
        "POST",
        "/tables/{table_id}/chat",
        "_post_chat",
        _PLAY,
        "Manda uma mensagem de chat ou um sussurro",
        "bearer",
        ChatMessageView,
        status=201,
        request=ChatRequest,
        failures=(
            _BAD_BODY,
            _NO_TABLE,
            Failure(409, "`ended`: a mesa foi encerrada"),
            Failure(422, "`bad_recipient`: o destinatário não é outro jogador da mesa"),
            Failure(429, "`chat_rate_limited`: uma mensagem por segundo por jogador"),
        ),
        notes="Sem `to`, vai para a mesa toda; com `to`, só para esse jogador.",
    ),
    Endpoint(
        "GET",
        "/tables/{table_id}/chat",
        "_get_chat",
        _PLAY,
        "Lê as mensagens de chat",
        "bearer",
        ChatView,
        query=(Query("since", "`seq` da última mensagem vista"),),
        failures=(Failure(400, "`bad_request`: parâmetro inválido"), _NO_TABLE),
        notes="Só as mensagens visíveis para quem lê: as públicas e os sussurros enviados ou recebidos.",
    ),
    Endpoint(
        "GET",
        "/tables/{table_id}/invites",
        "_table_invites",
        _HOST,
        "Os convites diretos pendentes da mesa",
        "host",
        ListOf(TableInviteView),
        failures=_INVITE_HOST_FAILURES,
    ),
    Endpoint(
        "POST",
        "/tables/{table_id}/invites",
        "_invite_friend",
        _HOST,
        "Convida um amigo do anfitrião para a mesa",
        "host",
        ListOf(TableInviteView),
        status=201,
        request=InviteRequest,
        failures=(
            _BAD_BODY,
            *_INVITE_HOST_FAILURES,
            Failure(
                409,
                "`not_a_friend`, `already_seated`, `invite_pending`, `table_full`, `table_ended` ou `too_many_invites`",
            ),
        ),
        notes=(
            "O convite é da conta para a conta: não leva o código de convite da mesa. O anfitrião precisa estar com a "
            "conta. Responde com os convites pendentes da mesa."
        ),
    ),
    Endpoint(
        "DELETE",
        "/tables/{table_id}/invites/{account_id}",
        "_cancel_invite",
        _HOST,
        "Cancela um convite direto pendente",
        "host",
        ListOf(TableInviteView),
        failures=(
            *_INVITE_HOST_FAILURES,
            Failure(404, "`invite_not_found`: não há convite pendente para essa conta"),
        ),
        notes="Responde com os convites pendentes que sobraram.",
    ),
    Endpoint(
        "POST",
        "/tables/{table_id}/lifecycle",
        "_lifecycle",
        _HOST,
        "Muda a fase da mesa",
        "host",
        TableView,
        request=LifecycleRequest,
        failures=(
            _BAD_BODY,
            _NO_TABLE,
            Failure(403, "`forbidden`: só o anfitrião"),
            _STALE,
            Failure(409, "`no_characters`, `invalid_transition` ou `ended`"),
        ),
        notes="`start`, `pause`, `resume` e `end`.",
    ),
    Endpoint(
        "POST",
        "/tables/{table_id}/copilot",
        "_copilot",
        _HOST,
        "Pergunta ao copiloto do anfitrião",
        "host",
        CopilotAnswer,
        request=CopilotRequest,
        failures=(
            _BAD_BODY,
            _NO_TABLE,
            Failure(403, "`forbidden`: só o anfitrião"),
            Failure(409, "`llm_disabled` ou `copilot_busy`"),
            Failure(422, "`context_too_large`: a campanha não cabe no contexto"),
            Failure(429, "`copilot_rate_limited`"),
            Failure(502, "`llm_unavailable`: o servidor de LLM falhou"),
        ),
        notes="A resposta volta só a quem perguntou e não altera nada.",
    ),
    Endpoint(
        "GET",
        "/editor/campaigns",
        "_editor_campaigns",
        _EDITOR_CAMPAIGNS,
        "Lista as campanhas do editor",
        "local",
        ListOf(EditorCampaign),
        failures=(_NOT_LOCAL,),
    ),
    Endpoint(
        "POST",
        "/editor/campaigns",
        "_editor_create",
        _EDITOR_CAMPAIGNS,
        "Cria uma campanha",
        "local",
        EditorCampaign,
        status=201,
        request=SaveRequest,
        failures=(
            _BAD_BODY,
            _NOT_LOCAL,
            Failure(409, "`campaign_exists`: já há uma campanha com esse id"),
            _INVALID,
        ),
    ),
    Endpoint(
        "GET",
        "/editor/campaigns/{campaign_id}",
        "_editor_get",
        _EDITOR_CAMPAIGNS,
        "A campanha inteira",
        "local",
        Campaign,
        failures=(_NOT_LOCAL, _NO_CAMPAIGN, Failure(409, "`campaign_unreadable`")),
    ),
    Endpoint(
        "PUT",
        "/editor/campaigns/{campaign_id}",
        "_editor_update",
        _EDITOR_CAMPAIGNS,
        "Grava uma campanha existente",
        "local",
        EditorCampaign,
        request=SaveRequest,
        failures=(
            _BAD_BODY,
            _NOT_LOCAL,
            _NO_CAMPAIGN,
            Failure(409, "`campaign_id_changed`, `campaign_in_use` ou `campaign_unreadable`"),
            _INVALID,
        ),
    ),
    Endpoint(
        "POST",
        "/editor/validate",
        "_editor_validate",
        _EDITOR_CAMPAIGNS,
        "Valida uma campanha sem gravar",
        "local",
        ValidationReport,
        request=ValidateRequest,
        failures=(_BAD_BODY, _NOT_LOCAL),
    ),
    Endpoint(
        "POST",
        "/editor/preview",
        "_editor_preview",
        _EDITOR_CAMPAIGNS,
        "Prévia do que a campanha mostra",
        "local",
        PreviewView,
        request=ValidateRequest,
        failures=(_BAD_BODY, _NOT_LOCAL),
    ),
    Endpoint(
        "GET",
        "/editor/campaigns/{campaign_id}/tables",
        "_editor_tables",
        _EDITOR_TABLES,
        "Mesas de uma campanha",
        "local",
        ListOf(EditorTable),
        failures=(_NOT_LOCAL, _NO_CAMPAIGN_TABLES),
    ),
    Endpoint(
        "DELETE",
        "/editor/tables/{table_id}",
        "_editor_archive_table",
        _EDITOR_TABLES,
        "Arquiva uma mesa",
        "local",
        EditorTableClosed,
        failures=(_NOT_LOCAL, _NO_TABLE),
        notes="Não apaga: o estado e o log ficam, e a mesa pode voltar.",
    ),
    Endpoint(
        "GET",
        "/editor/campaigns/{campaign_id}/archived-tables",
        "_editor_archived_tables",
        _EDITOR_TABLES,
        "Mesas arquivadas de uma campanha",
        "local",
        ListOf(ArchivedTable),
        failures=(_NOT_LOCAL, _NO_CAMPAIGN_TABLES),
    ),
    Endpoint(
        "POST",
        "/editor/archived-tables/{table_id}/restore",
        "_editor_restore_table",
        _EDITOR_TABLES,
        "Traz uma mesa arquivada de volta",
        "local",
        EditorTable,
        failures=(_NOT_LOCAL, _NO_ARCHIVED, _UNREADABLE, Failure(409, "`table_limit`")),
        notes="Com os mesmos tokens e convite.",
    ),
    Endpoint(
        "GET",
        "/editor/archived-tables/{table_id}/log",
        "_editor_table_history",
        _EDITOR_TABLES,
        "O log inteiro de uma mesa arquivada",
        "local",
        ArchivedLog,
        failures=(_NOT_LOCAL, _NO_ARCHIVED),
    ),
    Endpoint(
        "DELETE",
        "/editor/archived-tables/{table_id}",
        "_editor_purge_table",
        _EDITOR_TABLES,
        "Apaga de vez uma mesa arquivada",
        "local",
        EditorTableClosed,
        failures=(_NOT_LOCAL, _NO_ARCHIVED),
        notes="Definitivo: não há como desfazer.",
    ),
    Endpoint(
        "POST",
        "/editor/tables/{table_id}/host-access",
        "_editor_host_access",
        _EDITOR_TABLES,
        "Novo acesso de anfitrião para uma mesa",
        "local",
        HostAccess,
        failures=(_NOT_LOCAL, _NO_TABLE, _UNREADABLE),
    ),
    Endpoint(
        "GET",
        "/editor/settings/llm",
        "_editor_llm_get",
        _EDITOR_LLM,
        "Como o mestre de IA está configurado",
        "local",
        LlmSettingsView,
        failures=(_NOT_LOCAL,),
        notes="A chave nunca volta: só `key_set` diz se há uma.",
    ),
    Endpoint(
        "PUT",
        "/editor/settings/llm",
        "_editor_llm_put",
        _EDITOR_LLM,
        "Grava a configuração do mestre de IA",
        "local",
        LlmSettingsView,
        request=LlmSettingsUpdate,
        failures=(
            _BAD_BODY,
            _NOT_LOCAL,
            Failure(422, "`invalid_settings`: endereço ou valor recusado"),
        ),
        notes="`api_key` ausente mantém a atual.",
    ),
    Endpoint(
        "DELETE",
        "/editor/settings/llm",
        "_editor_llm_clear",
        _EDITOR_LLM,
        "Apaga o que a tela guardou, chave inclusive",
        "local",
        LlmSettingsView,
        failures=(_NOT_LOCAL,),
        notes="Volta ao ambiente do servidor, se houver.",
    ),
    Endpoint(
        "DELETE",
        "/editor/settings/llm/key",
        "_editor_llm_clear_key",
        _EDITOR_LLM,
        "Apaga só a chave",
        "local",
        LlmSettingsView,
        failures=(_NOT_LOCAL,),
    ),
    Endpoint(
        "POST",
        "/editor/settings/llm/test",
        "_editor_llm_test",
        _EDITOR_LLM,
        "Faz uma chamada curta ao LLM em uso",
        "local",
        LlmTestResult,
        failures=(_NOT_LOCAL,),
        notes="A resposta é uma frase fixa, nunca o corpo do servidor nem o endereço.",
    ),
    Endpoint(
        "GET",
        "/editor/systems",
        "_editor_systems",
        _EDITOR_SYSTEMS,
        "Lista os sistemas de regras",
        "local",
        ListOf(SystemInfo),
        failures=(_NOT_LOCAL,),
    ),
    Endpoint(
        "GET",
        "/editor/systems/{system_id}",
        "_editor_system",
        _EDITOR_SYSTEMS,
        "O catálogo de um sistema",
        "local",
        RulesView,
        failures=(_NOT_LOCAL, Failure(404, "`not_found`: sistema desconhecido")),
    ),
    Endpoint(
        "POST",
        "/accounts",
        "_signup",
        _ACCOUNT,
        "Cria uma conta e já entra nela",
        "public",
        AccountStarted,
        status=201,
        request=SignupRequest,
        failures=(
            _BAD_BODY,
            _SECURE,
            Failure(
                403,
                "`invite_required`: de fora da máquina do servidor, criar conta pede o convite de uma mesa",
            ),
            Failure(401, "`invalid_invite`: convite errado ou mesa inexistente (a mesma resposta)"),
            Failure(
                422,
                "`bad_handle`: nome de usuário fora de 3 a 24 letras minúsculas, números, hífen ou sublinhado; "
                "`bad_display_name`; `bad_password`",
            ),
            Failure(
                409,
                "`handle_taken`: o nome de usuário já existe; `accounts_full`: o teto de contas",
            ),
            _RATE,
        ),
        notes=(
            "Só em conexão segura. A sessão vai no cookie `HttpOnly` da resposta, nunca no corpo. O "
            "`recovery_code` só aparece aqui. O convite da mesa não é consumido."
        ),
    ),
    Endpoint(
        "POST",
        "/accounts/login",
        "_login",
        _ACCOUNT,
        "Entra com usuário e senha",
        "public",
        AccountStarted,
        request=LoginRequest,
        failures=(_BAD_BODY, _SECURE, _BAD_CREDENTIALS, _RATE),
        notes="Só em conexão segura. Falhas seguidas da mesma origem passam a esperar, cada vez mais.",
    ),
    Endpoint(
        "POST",
        "/accounts/recover",
        "_recover",
        _ACCOUNT,
        "Define uma senha nova com o código de recuperação",
        "public",
        AccountStarted,
        request=RecoverRequest,
        failures=(_BAD_BODY, _SECURE, _BAD_CREDENTIALS, _BAD_PASSWORD, _RATE),
        notes=(
            "O código vale uma vez. Encerra todas as sessões, abre uma nova e devolve um código novo "
            "(só aparece aqui)."
        ),
    ),
    Endpoint(
        "POST",
        "/accounts/logout",
        "_logout",
        _ACCOUNT,
        "Sai desta sessão",
        "account",
        Done,
        failures=(_SECURE,),
        notes="Revoga a sessão do cookie e manda o navegador apagá-lo.",
    ),
    Endpoint(
        "GET",
        "/accounts/me",
        "_me",
        _ACCOUNT,
        "A conta de quem está logado",
        "account",
        AccountView,
        failures=(_SECURE, _NO_SESSION),
    ),
    Endpoint(
        "PUT",
        "/accounts/me",
        "_rename_me",
        _ACCOUNT,
        "Troca o nome para mostrar da conta",
        "account",
        AccountView,
        request=RenameRequest,
        failures=(
            _BAD_BODY,
            _SECURE,
            _NO_SESSION,
            Failure(422, "`bad_display_name`: o nome precisa ter de 1 a 40 caracteres"),
        ),
        notes="O usuário (o jeito de entrar) não muda.",
    ),
    Endpoint(
        "GET",
        "/accounts/me/tables",
        "_my_tables",
        _ACCOUNT,
        "As mesas em que a conta tem assento",
        "account",
        ListOf(MyTable),
        failures=(_SECURE, _NO_SESSION),
        notes=(
            "Só as ativas, a mais recente primeiro. Traz o que a pessoa já sabe da própria mesa: nunca token, "
            "convite nem dado de outros jogadores."
        ),
    ),
    Endpoint(
        "GET",
        "/accounts/me/friends",
        "_friends",
        _ACCOUNT,
        "Os amigos e os pedidos de amizade da conta",
        "account",
        FriendsList,
        failures=(_SECURE, _NO_SESSION),
        notes="Cada pessoa aparece só com o usuário e o nome para mostrar.",
    ),
    Endpoint(
        "POST",
        "/accounts/me/friends",
        "_ask_friend",
        _ACCOUNT,
        "Pede amizade pelo nome de usuário",
        "account",
        FriendsList,
        request=FriendRequest,
        failures=(
            _BAD_BODY,
            _SECURE,
            _NO_SESSION,
            Failure(404, "`account_not_found`: não há conta com esse usuário"),
            Failure(422, "`friend_self`: o pedido é para a própria conta"),
            Failure(
                409,
                "`already_friends`, `request_pending`, `too_many_friends` ou `too_many_requests`",
            ),
            Failure(429, "`rate_limited`: erros de usuário demais em pouco tempo"),
        ),
        notes=(
            "Se a outra pessoa já tinha pedido amizade a esta conta, os dois viram amigos na hora. Responde com a "
            "lista atualizada."
        ),
    ),
    Endpoint(
        "POST",
        "/accounts/me/friends/{account_id}/accept",
        "_accept_friend",
        _ACCOUNT,
        "Aceita um pedido de amizade recebido",
        "account",
        FriendsList,
        failures=(
            _SECURE,
            _NO_SESSION,
            Failure(404, "`friendship_not_found`: não há pedido desta pessoa para esta conta"),
            Failure(409, "`too_many_friends`: uma das duas contas já tem o máximo de amigos"),
        ),
    ),
    Endpoint(
        "DELETE",
        "/accounts/me/friends/{account_id}",
        "_remove_friend",
        _ACCOUNT,
        "Recusa, cancela ou desfaz uma amizade",
        "account",
        FriendsList,
        failures=(
            _SECURE,
            _NO_SESSION,
            Failure(404, "`friendship_not_found`: não há pedido nem amizade com esta pessoa"),
        ),
        notes="Apaga o que existir entre as duas contas (pedido recebido, pedido enviado ou amizade); não avisa a outra.",
    ),
    Endpoint(
        "GET",
        "/accounts/me/invites",
        "_my_invites",
        _ACCOUNT,
        "Os convites diretos para mesas que a conta recebeu",
        "account",
        ListOf(InviteView),
        failures=(_SECURE, _NO_SESSION),
        notes=(
            "Só de mesas ainda abertas em que a conta não está, o mais novo primeiro. Traz o título, o anfitrião e quantos "
            "jogadores já estão, sem nomes e sem o código de convite."
        ),
    ),
    Endpoint(
        "POST",
        "/accounts/me/invites/{table_id}/accept",
        "_accept_invite",
        _ACCOUNT,
        "Aceita um convite direto e entra na mesa",
        "account",
        MyTable,
        request=AcceptInviteRequest,
        failures=(
            _BAD_BODY,
            _SECURE,
            _NO_SESSION,
            Failure(404, "`invite_not_found`: não há convite desta mesa para esta conta"),
            Failure(
                409, "`name_taken`, `table_full` ou `table_ended`: como entrar por convite de link"
            ),
        ),
        notes=(
            "Sem `name`, entra com o nome para mostrar da conta. Em `name_taken` o convite continua valendo e a pessoa "
            "pode tentar com outro nome."
        ),
    ),
    Endpoint(
        "DELETE",
        "/accounts/me/invites/{table_id}",
        "_decline_invite",
        _ACCOUNT,
        "Recusa um convite direto",
        "account",
        Done,
        failures=(
            _SECURE,
            _NO_SESSION,
            Failure(404, "`invite_not_found`: não há convite desta mesa para esta conta"),
        ),
        notes="Não avisa o anfitrião.",
    ),
    Endpoint(
        "GET",
        "/accounts/me/sessions",
        "_my_sessions",
        _ACCOUNT,
        "Os aparelhos conectados",
        "account",
        ListOf(SessionView),
        failures=(_SECURE, _NO_SESSION),
    ),
    Endpoint(
        "DELETE",
        "/accounts/me/sessions/{session_id}",
        "_revoke_session",
        _ACCOUNT,
        "Encerra a sessão de um aparelho",
        "account",
        Done,
        failures=(
            _SECURE,
            _NO_SESSION,
            Failure(404, "`session_not_found`: a sessão não existe ou é de outra conta"),
        ),
    ),
    Endpoint(
        "POST",
        "/accounts/me/logout-others",
        "_logout_others",
        _ACCOUNT,
        "Sai de todos os outros aparelhos",
        "account",
        Done,
        request=PasswordConfirm,
        failures=(_BAD_BODY, _SECURE, _NO_SESSION, _BAD_CREDENTIALS, _RATE),
        notes="Pede a senha. A sessão atual continua.",
    ),
    Endpoint(
        "POST",
        "/accounts/me/password",
        "_change_password",
        _ACCOUNT,
        "Troca a senha",
        "account",
        Done,
        request=PasswordChange,
        failures=(_BAD_BODY, _SECURE, _NO_SESSION, _BAD_CREDENTIALS, _BAD_PASSWORD, _RATE),
        notes="Pede a senha atual e encerra as outras sessões.",
    ),
    Endpoint(
        "POST",
        "/accounts/me/recovery",
        "_new_recovery_code",
        _ACCOUNT,
        "Gera outro código de recuperação",
        "account",
        RecoveryCode,
        request=PasswordConfirm,
        failures=(_BAD_BODY, _SECURE, _NO_SESSION, _BAD_CREDENTIALS, _RATE),
        notes="Pede a senha. O código anterior deixa de valer; o novo só aparece nesta resposta.",
    ),
    Endpoint(
        "POST",
        "/tables/{table_id}/claim",
        "_claim_seat",
        _TABLE,
        "Passa o assento de convidado para a conta",
        "account",
        TableView,
        failures=(
            _SECURE,
            _NO_SESSION,
            _NO_TABLE,
            Failure(
                401, "`unauthorized`: o token de convidado do `Authorization` não é de ninguém"
            ),
            Failure(409, "`account_already_seated`: a conta já tem outro assento nesta mesa"),
        ),
        notes=(
            "A conta vem do cookie; o assento, do token de convidado no `Authorization`. O token de convidado "
            "morre na hora: repetir o pedido dá `401`. Nome, papel e personagens não mudam."
        ),
    ),
)
