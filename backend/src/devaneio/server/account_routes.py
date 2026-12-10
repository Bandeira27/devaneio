"""As rotas de conta: cadastro, sessão, perfil, amigos, convites diretos e reivindicar assento.

Só dados, como ``routes.py``: o roteador e o documento OpenAPI leem esta tabela junto com a das rotas de mesa.
"""

from __future__ import annotations

from .models import (
    AcceptInviteRequest,
    AccountStarted,
    AccountView,
    Done,
    FriendRequest,
    FriendsList,
    InviteRequest,
    InviteView,
    LoginRequest,
    MyTable,
    PasswordChange,
    PasswordConfirm,
    RecoverRequest,
    RecoveryCode,
    RenameRequest,
    SessionView,
    SignupRequest,
    TableInviteView,
    TableView,
)
from .route_types import (
    ACCOUNT,
    BAD_BODY,
    BAD_CREDENTIALS,
    BAD_PASSWORD,
    HOST,
    INVITE_HOST_FAILURES,
    NO_SESSION,
    NO_TABLE,
    RATE,
    SECURE,
    TABLE,
    Endpoint,
    Failure,
    ListOf,
)

ACCOUNT_ENDPOINTS: tuple[Endpoint, ...] = (
    Endpoint(
        "GET",
        "/tables/{table_id}/invites",
        "_table_invites",
        HOST,
        "Os convites diretos pendentes da mesa",
        "host",
        ListOf(TableInviteView),
        failures=INVITE_HOST_FAILURES,
    ),
    Endpoint(
        "POST",
        "/tables/{table_id}/invites",
        "_invite_friend",
        HOST,
        "Convida um amigo do anfitrião para a mesa",
        "host",
        ListOf(TableInviteView),
        status=201,
        request=InviteRequest,
        failures=(
            BAD_BODY,
            *INVITE_HOST_FAILURES,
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
        HOST,
        "Cancela um convite direto pendente",
        "host",
        ListOf(TableInviteView),
        failures=(
            *INVITE_HOST_FAILURES,
            Failure(404, "`invite_not_found`: não há convite pendente para essa conta"),
        ),
        notes="Responde com os convites pendentes que sobraram.",
    ),
    Endpoint(
        "POST",
        "/accounts",
        "_signup",
        ACCOUNT,
        "Cria uma conta e já entra nela",
        "public",
        AccountStarted,
        status=201,
        request=SignupRequest,
        failures=(
            BAD_BODY,
            SECURE,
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
            RATE,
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
        ACCOUNT,
        "Entra com usuário e senha",
        "public",
        AccountStarted,
        request=LoginRequest,
        failures=(BAD_BODY, SECURE, BAD_CREDENTIALS, RATE),
        notes="Só em conexão segura. Falhas seguidas da mesma origem passam a esperar, cada vez mais.",
    ),
    Endpoint(
        "POST",
        "/accounts/recover",
        "_recover",
        ACCOUNT,
        "Define uma senha nova com o código de recuperação",
        "public",
        AccountStarted,
        request=RecoverRequest,
        failures=(BAD_BODY, SECURE, BAD_CREDENTIALS, BAD_PASSWORD, RATE),
        notes=(
            "O código vale uma vez. Encerra todas as sessões, abre uma nova e devolve um código novo "
            "(só aparece aqui)."
        ),
    ),
    Endpoint(
        "POST",
        "/accounts/logout",
        "_logout",
        ACCOUNT,
        "Sai desta sessão",
        "account",
        Done,
        failures=(SECURE,),
        notes="Revoga a sessão do cookie e manda o navegador apagá-lo.",
    ),
    Endpoint(
        "GET",
        "/accounts/me",
        "_me",
        ACCOUNT,
        "A conta de quem está logado",
        "account",
        AccountView,
        failures=(SECURE, NO_SESSION),
    ),
    Endpoint(
        "PUT",
        "/accounts/me",
        "_rename_me",
        ACCOUNT,
        "Troca o nome para mostrar da conta",
        "account",
        AccountView,
        request=RenameRequest,
        failures=(
            BAD_BODY,
            SECURE,
            NO_SESSION,
            Failure(422, "`bad_display_name`: o nome precisa ter de 1 a 40 caracteres"),
        ),
        notes="O usuário (o jeito de entrar) não muda.",
    ),
    Endpoint(
        "GET",
        "/accounts/me/tables",
        "_my_tables",
        ACCOUNT,
        "As mesas em que a conta tem assento",
        "account",
        ListOf(MyTable),
        failures=(SECURE, NO_SESSION),
        notes=(
            "Só as ativas, a mais recente primeiro. Traz o que a pessoa já sabe da própria mesa: nunca token, "
            "convite nem dado de outros jogadores."
        ),
    ),
    Endpoint(
        "GET",
        "/accounts/me/friends",
        "_friends",
        ACCOUNT,
        "Os amigos e os pedidos de amizade da conta",
        "account",
        FriendsList,
        failures=(SECURE, NO_SESSION),
        notes="Cada pessoa aparece só com o usuário e o nome para mostrar.",
    ),
    Endpoint(
        "POST",
        "/accounts/me/friends",
        "_ask_friend",
        ACCOUNT,
        "Pede amizade pelo nome de usuário",
        "account",
        FriendsList,
        request=FriendRequest,
        failures=(
            BAD_BODY,
            SECURE,
            NO_SESSION,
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
        ACCOUNT,
        "Aceita um pedido de amizade recebido",
        "account",
        FriendsList,
        failures=(
            SECURE,
            NO_SESSION,
            Failure(404, "`friendship_not_found`: não há pedido desta pessoa para esta conta"),
            Failure(409, "`too_many_friends`: uma das duas contas já tem o máximo de amigos"),
        ),
    ),
    Endpoint(
        "DELETE",
        "/accounts/me/friends/{account_id}",
        "_remove_friend",
        ACCOUNT,
        "Recusa, cancela ou desfaz uma amizade",
        "account",
        FriendsList,
        failures=(
            SECURE,
            NO_SESSION,
            Failure(404, "`friendship_not_found`: não há pedido nem amizade com esta pessoa"),
        ),
        notes="Apaga o que existir entre as duas contas (pedido recebido, pedido enviado ou amizade); não avisa a outra.",
    ),
    Endpoint(
        "GET",
        "/accounts/me/invites",
        "_my_invites",
        ACCOUNT,
        "Os convites diretos para mesas que a conta recebeu",
        "account",
        ListOf(InviteView),
        failures=(SECURE, NO_SESSION),
        notes=(
            "Só de mesas ainda abertas em que a conta não está, o mais novo primeiro. Traz o título, o anfitrião e quantos "
            "jogadores já estão, sem nomes e sem o código de convite."
        ),
    ),
    Endpoint(
        "POST",
        "/accounts/me/invites/{table_id}/accept",
        "_accept_invite",
        ACCOUNT,
        "Aceita um convite direto e entra na mesa",
        "account",
        MyTable,
        request=AcceptInviteRequest,
        failures=(
            BAD_BODY,
            SECURE,
            NO_SESSION,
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
        ACCOUNT,
        "Recusa um convite direto",
        "account",
        Done,
        failures=(
            SECURE,
            NO_SESSION,
            Failure(404, "`invite_not_found`: não há convite desta mesa para esta conta"),
        ),
        notes="Não avisa o anfitrião.",
    ),
    Endpoint(
        "GET",
        "/accounts/me/sessions",
        "_my_sessions",
        ACCOUNT,
        "Os aparelhos conectados",
        "account",
        ListOf(SessionView),
        failures=(SECURE, NO_SESSION),
    ),
    Endpoint(
        "DELETE",
        "/accounts/me/sessions/{session_id}",
        "_revoke_session",
        ACCOUNT,
        "Encerra a sessão de um aparelho",
        "account",
        Done,
        failures=(
            SECURE,
            NO_SESSION,
            Failure(404, "`session_not_found`: a sessão não existe ou é de outra conta"),
        ),
    ),
    Endpoint(
        "POST",
        "/accounts/me/logout-others",
        "_logout_others",
        ACCOUNT,
        "Sai de todos os outros aparelhos",
        "account",
        Done,
        request=PasswordConfirm,
        failures=(BAD_BODY, SECURE, NO_SESSION, BAD_CREDENTIALS, RATE),
        notes="Pede a senha. A sessão atual continua.",
    ),
    Endpoint(
        "POST",
        "/accounts/me/password",
        "_change_password",
        ACCOUNT,
        "Troca a senha",
        "account",
        Done,
        request=PasswordChange,
        failures=(BAD_BODY, SECURE, NO_SESSION, BAD_CREDENTIALS, BAD_PASSWORD, RATE),
        notes="Pede a senha atual e encerra as outras sessões.",
    ),
    Endpoint(
        "POST",
        "/accounts/me/recovery",
        "_new_recovery_code",
        ACCOUNT,
        "Gera outro código de recuperação",
        "account",
        RecoveryCode,
        request=PasswordConfirm,
        failures=(BAD_BODY, SECURE, NO_SESSION, BAD_CREDENTIALS, RATE),
        notes="Pede a senha. O código anterior deixa de valer; o novo só aparece nesta resposta.",
    ),
    Endpoint(
        "POST",
        "/tables/{table_id}/claim",
        "_claim_seat",
        TABLE,
        "Passa o assento de convidado para a conta",
        "account",
        TableView,
        failures=(
            SECURE,
            NO_SESSION,
            NO_TABLE,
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
