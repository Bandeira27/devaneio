"""As rotas do anfitrião: fase da mesa, copiloto e convites diretos."""

from __future__ import annotations

from ...models import (
    CopilotAnswer,
    CopilotRequest,
    InviteRequest,
    LifecycleRequest,
    TableInviteView,
    TableView,
)
from .common import AccountId, Asked, HostCredential, Invites, Service, TableId, fails, router
from .failures import BAD_BODY, HOST, INVITE_HOST_FAILURES, NO_TABLE, STALE, Failure

hosts = router("host")
ROUTERS = (hosts,)


@hosts.post(
    "/tables/{table_id}/lifecycle",
    tags=[HOST],
    responses=fails(
        BAD_BODY,
        NO_TABLE,
        Failure(403, "`forbidden`: só o anfitrião"),
        STALE,
        Failure(409, "`no_characters`, `invalid_transition` ou `ended`"),
    ),
)
def lifecycle(
    table_id: TableId, body: LifecycleRequest, service: Service, asked: Asked
) -> TableView:
    """Muda a fase da mesa.

    `start`, `pause`, `resume` e `end`.
    """
    return service.set_phase(table_id, asked.credential, body)


@hosts.post(
    "/tables/{table_id}/copilot",
    tags=[HOST],
    responses=fails(
        BAD_BODY,
        NO_TABLE,
        Failure(403, "`forbidden`: só o anfitrião"),
        Failure(409, "`llm_disabled` ou `copilot_busy`"),
        Failure(422, "`context_too_large`: a campanha não cabe no contexto"),
        Failure(429, "`copilot_rate_limited` ou `llm_budget_exhausted` (teto diário do servidor)"),
        Failure(502, "`llm_unavailable`: o servidor de LLM falhou"),
    ),
)
def copilot(
    table_id: TableId, body: CopilotRequest, service: Service, asked: Asked
) -> CopilotAnswer:
    """Pergunta ao copiloto do anfitrião.

    A resposta volta só a quem perguntou e não altera nada.
    """
    return service.copilot(table_id, asked.credential, body)


@hosts.get("/tables/{table_id}/invites", tags=[HOST], responses=fails(*INVITE_HOST_FAILURES))
def table_invites(
    table_id: TableId, invites: Invites, host: HostCredential
) -> list[TableInviteView]:
    """Os convites diretos pendentes da mesa."""
    return invites.pending(table_id, host)


@hosts.post(
    "/tables/{table_id}/invites",
    tags=[HOST],
    status_code=201,
    responses=fails(
        BAD_BODY,
        *INVITE_HOST_FAILURES,
        Failure(
            409,
            "`not_a_friend`, `already_seated`, `invite_pending`, `table_full`, `table_ended` ou `too_many_invites`",
        ),
    ),
)
def invite_friend(
    table_id: TableId, body: InviteRequest, invites: Invites, host: HostCredential
) -> list[TableInviteView]:
    """Convida um amigo do anfitrião para a mesa.

    O convite é da conta para a conta: não leva o código de convite da mesa. O anfitrião precisa estar com a
    conta. Responde com os convites pendentes da mesa.
    """
    invites.invite(table_id, host, body.account_id)
    return invites.pending(table_id, host)


@hosts.delete(
    "/tables/{table_id}/invites/{account_id}",
    tags=[HOST],
    responses=fails(
        *INVITE_HOST_FAILURES,
        Failure(404, "`invite_not_found`: não há convite pendente para essa conta"),
    ),
)
def cancel_invite(
    table_id: TableId, account_id: AccountId, invites: Invites, host: HostCredential
) -> list[TableInviteView]:
    """Cancela um convite direto pendente.

    Responde com os convites pendentes que sobraram.
    """
    invites.cancel(table_id, host, account_id)
    return invites.pending(table_id, host)
