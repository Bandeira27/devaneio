"""As rotas da mesa: saúde, catálogo, criar, entrar e ler."""

from __future__ import annotations

from devaneio.schema import Campaign

from ...auth import bearer_token
from ...errors import ApiFailure
from ...models import (
    BookView,
    CampaignSummary,
    CampaignView,
    ConversationView,
    CreateTableRequest,
    HealthView,
    InvitePreview,
    InvitePreviewRequest,
    JoinRequest,
    RulesView,
    TableCreated,
    TableJoined,
    TableView,
)
from .common import (
    Asked,
    Member,
    NpcId,
    Service,
    TableId,
    fails,
    may_create_table,
    router,
    signed_in,
)
from .failures import BAD_BODY, CATALOG, NO_SESSION, NO_TABLE, SECURE, SERVER, TABLE, Failure

public = router("public")
makers = router("account", before=may_create_table)
players = router("bearer")
members = router("account", before=signed_in)
ROUTERS = (
    public,
    makers,
    players,
    members,
)


@public.get("/health", tags=[SERVER])
def health(service: Service) -> HealthView:
    """Confere que o servidor atende e o banco abre.

    Sem conta e sem dado do servidor na resposta; não chama o LLM. Serve ao `healthcheck` do contêiner. Com o
    banco ocupado ou fechado responde `503`.
    """
    service.storage.check_database()
    return HealthView(status="ok")


@public.get("/campaigns", tags=[CATALOG])
def campaigns(service: Service) -> list[CampaignSummary]:
    """Lista as campanhas do catálogo."""
    return service.list_campaigns()


@makers.post(
    "/tables",
    tags=[TABLE],
    status_code=201,
    responses=fails(
        BAD_BODY,
        Failure(401, "`sign_in_required`: fora da própria máquina só quem entrou numa conta cria"),
        Failure(404, "`campaign_not_found`: campanha fora do catálogo"),
        Failure(409, "`table_limit`: o servidor já tem o máximo de mesas"),
        Failure(409, "`account_table_limit`: a conta já hospeda o máximo de mesas não encerradas"),
    ),
)
def create_table(body: CreateTableRequest, service: Service, asked: Asked) -> TableCreated:
    """Cria uma mesa.

    O token do anfitrião só aparece nesta resposta. Na própria máquina do servidor (loopback, sem cabeçalho de
    proxy) não precisa de conta; com a sessão da conta, o assento do anfitrião fica ligado a ela e a mesa
    aparece em `/accounts/me/tables`.
    """
    account_id = None if asked.session is None else asked.session.account_id
    return service.create_table(body, account_id=account_id)


@players.get("/tables/{table_id}", tags=[TABLE], responses=fails(NO_TABLE))
def get_table(table_id: TableId, service: Service, asked: Asked) -> TableView:
    """A mesa, para quem está nela."""
    return service.get_table(table_id, asked.credential)


@players.get("/tables/{table_id}/campaign", tags=[TABLE], responses=fails(NO_TABLE))
def get_campaign(table_id: TableId, service: Service, asked: Asked) -> Campaign | CampaignView:
    """A campanha da mesa.

    O anfitrião recebe a campanha inteira; o jogador, só o que o `olhar` mostra.
    """
    return service.get_campaign(table_id, asked.credential)


@players.get("/tables/{table_id}/book", tags=[TABLE], responses=fails(NO_TABLE))
def get_book(table_id: TableId, service: Service, asked: Asked) -> BookView:
    """O Livro da mesa.

    O que o grupo já conheceu: locais, NPCs, marcos iniciados e fatos revelados. Igual para o anfitrião e para o
    jogador; sem notas privadas, facções, disposição, saídas nem nada que ainda não se conheça.
    """
    return service.get_book(table_id, asked.credential)


@players.get(
    "/tables/{table_id}/npcs/{npc_id}/conversation",
    tags=[TABLE],
    responses=fails(
        NO_TABLE, Failure(404, "`npc_not_found`: o NPC não existe ou o grupo ainda não o conheceu")
    ),
)
def get_conversation(
    table_id: TableId, npc_id: NpcId, service: Service, asked: Asked
) -> ConversationView:
    """A conversa do grupo com um NPC.

    Pública ao grupo: igual para o anfitrião e para o jogador. Traz os tópicos abertos agora (só os de fala
    escrita, sem o texto) e as últimas 50 trocas. O jogador só lê a de um NPC que o Livro mostra; o anfitrião, a
    de qualquer um da campanha.
    """
    return service.get_conversation(table_id, asked.credential, npc_id)


@players.get("/tables/{table_id}/rules", tags=[TABLE], responses=fails(NO_TABLE))
def get_rules(table_id: TableId, service: Service, asked: Asked) -> RulesView:
    """O catálogo do sistema de regras.

    Serve para montar botões e o formulário de personagem; recursos do anfitrião não vão ao jogador.
    """
    return service.get_rules(table_id, asked.credential)


@public.post(
    "/tables/{table_id}/preview",
    tags=[TABLE],
    responses=fails(
        BAD_BODY,
        Failure(401, "`invalid_invite`: convite errado ou mesa inexistente (a mesma resposta)"),
    ),
)
def preview_invite(
    table_id: TableId, body: InvitePreviewRequest, service: Service
) -> InvitePreview:
    """Mostra para onde um convite leva.

    Só o nome da mesa. Não consulta o limite de jogadores.
    """
    return service.preview_invite(table_id, body)


@public.post(
    "/tables/{table_id}/players",
    tags=[TABLE],
    status_code=201,
    responses=fails(
        BAD_BODY,
        Failure(401, "`invalid_invite`: convite errado ou mesa inexistente (a mesma resposta)"),
        Failure(
            409,
            "`table_ended`, `table_full` (8 jogadores), `name_taken` (nome repetido) ou "
            "`account_already_seated` (a conta já tem assento)",
        ),
    ),
)
def join_table(table_id: TableId, body: JoinRequest, service: Service, asked: Asked) -> TableJoined:
    """Entra na mesa com o convite.

    O token de convidado só aparece nesta resposta. Quem entra com a sessão da conta (cookie) ganha o assento
    ligado a ela e `token` vem nulo.
    """
    account_id = None if asked.session is None else asked.session.account_id
    return service.join_table(table_id, body, account_id=account_id)


@members.post(
    "/tables/{table_id}/claim",
    tags=[TABLE],
    responses=fails(
        SECURE,
        NO_SESSION,
        NO_TABLE,
        Failure(401, "`unauthorized`: o token de convidado do `Authorization` não é de ninguém"),
        Failure(409, "`account_already_seated`: a conta já tem outro assento nesta mesa"),
    ),
)
def claim_seat(table_id: TableId, service: Service, asked: Asked, member: Member) -> TableView:
    """Passa o assento de convidado para a conta.

    A conta vem do cookie; o assento, do token de convidado no `Authorization`. O token de convidado morre na
    hora: repetir o pedido dá `401`. Nome, papel e personagens não mudam.
    """
    guest = bearer_token(asked.headers.get("Authorization"))
    if guest is None:
        raise ApiFailure(401, "unauthorized", "token ausente")
    return service.claim_seat(table_id, guest, member.account_id)
