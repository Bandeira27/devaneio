"""As rotas de conta: cadastro, sessão, perfil, amigos, convites, biblioteca e aparelhos."""

from __future__ import annotations

from ...accounts import AccountInfo
from ...friends import Friends, Person
from ...models import (
    AcceptInviteRequest,
    AccountStarted,
    AccountView,
    Done,
    FitRequest,
    FriendRequest,
    FriendsList,
    FriendView,
    InviteView,
    LibraryCharacterView,
    LibraryEdit,
    LibraryFit,
    LoginRequest,
    MyTable,
    PasswordChange,
    PasswordConfirm,
    RecoverRequest,
    RecoveryCode,
    RenameRequest,
    SaveCharacterRequest,
    SessionView,
    SignupPolicy,
    SignupRequest,
)
from .common import (
    AccountId,
    Door,
    Invites,
    LibraryId,
    Member,
    OwnLibrary,
    Service,
    SessionId,
    TableId,
    fails,
    open_door,
    router,
    signed_in,
)
from .failures import (
    ACCOUNT,
    BAD_BODY,
    BAD_CREDENTIALS,
    BAD_PASSWORD,
    NO_SESSION,
    NO_TABLE,
    RATE,
    SECURE,
    Failure,
)


def account_view(info: AccountInfo) -> AccountView:
    """A conta como a própria pessoa a vê."""
    return AccountView(id=info.id, handle=info.handle, display_name=info.display_name)


def friends_list(friends: Friends, account_id: str) -> FriendsList:
    """Os amigos e os pedidos de uma conta."""
    view = friends.of(account_id)

    def shown(people: list[Person]) -> list[FriendView]:
        return [FriendView(id=p.id, handle=p.handle, display_name=p.display_name) for p in people]

    return FriendsList(
        friends=shown(view.friends), incoming=shown(view.incoming), outgoing=shown(view.outgoing)
    )


entry = router("public", before=open_door)
leaving = router("account", before=open_door)
members = router("account", before=signed_in)
ROUTERS = (
    entry,
    leaving,
    members,
)


@entry.get("/accounts/signup-policy", tags=[ACCOUNT], responses=fails(SECURE))
def signup_policy(door: Door) -> SignupPolicy:
    """Se criar conta, neste acesso, pede um convite de cadastro.

    `requires_invite` é verdadeiro de fora da máquina do servidor e falso na própria máquina: é o que o `POST
    /accounts` vai exigir neste mesmo acesso. A tela usa para mostrar o campo do código logo.
    """
    return SignupPolicy(requires_invite=not door.connection.local)


@entry.post(
    "/accounts",
    tags=[ACCOUNT],
    status_code=201,
    responses=fails(
        BAD_BODY,
        SECURE,
        Failure(
            403,
            "`invite_required`: de fora da máquina do servidor, criar conta pede um convite de cadastro",
        ),
        Failure(
            401,
            "`invalid_invite`: convite de cadastro errado, já usado ou vencido (a mesma resposta)",
        ),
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
)
def signup(body: SignupRequest, door: Door) -> AccountStarted:
    """Cria uma conta e já entra nela.

    Só em conexão segura. A sessão vai no cookie `HttpOnly` da resposta, nunca no corpo. O `recovery_code` só
    aparece aqui. O convite da mesa não é consumido.
    """
    started = door.accounts.signup(
        body.handle,
        body.display_name,
        body.password,
        origin=door.connection.origin,
        local=door.connection.local,
        signup_code=body.signup_code,
        label=door.device,
    )
    return door.start(started)


@entry.post(
    "/accounts/login", tags=[ACCOUNT], responses=fails(BAD_BODY, SECURE, BAD_CREDENTIALS, RATE)
)
def login(body: LoginRequest, door: Door) -> AccountStarted:
    """Entra com usuário e senha.

    Só em conexão segura. Falhas seguidas da mesma origem passam a esperar, cada vez mais.
    """
    started = door.accounts.login(
        body.handle, body.password, origin=door.connection.origin, label=door.device
    )
    return door.start(started)


@entry.post(
    "/accounts/recover",
    tags=[ACCOUNT],
    responses=fails(BAD_BODY, SECURE, BAD_CREDENTIALS, BAD_PASSWORD, RATE),
)
def recover(body: RecoverRequest, door: Door) -> AccountStarted:
    """Define uma senha nova com o código de recuperação.

    O código vale uma vez. Encerra todas as sessões, abre uma nova e devolve um código novo (só aparece aqui).
    """
    started = door.accounts.recover(
        body.handle, body.code, body.password, origin=door.connection.origin, label=door.device
    )
    return door.start(started)


@leaving.post("/accounts/logout", tags=[ACCOUNT], responses=fails(SECURE))
def logout(door: Door) -> Done:
    """Sai desta sessão.

    Revoga a sessão do cookie e manda o navegador apagá-lo.
    """
    door.logout()
    return Done()


@members.get("/accounts/me", tags=[ACCOUNT], responses=fails(SECURE, NO_SESSION))
def me(door: Door, member: Member) -> AccountView:
    """A conta de quem está logado."""
    return account_view(door.accounts.account(member.account_id))


@members.put(
    "/accounts/me",
    tags=[ACCOUNT],
    responses=fails(
        BAD_BODY,
        SECURE,
        NO_SESSION,
        Failure(422, "`bad_display_name`: o nome precisa ter de 1 a 40 caracteres"),
    ),
)
def rename_me(body: RenameRequest, door: Door, member: Member) -> AccountView:
    """Troca o nome para mostrar da conta.

    O usuário (o jeito de entrar) não muda.
    """
    return account_view(door.accounts.rename(member.account_id, body.display_name))


@members.get("/accounts/me/tables", tags=[ACCOUNT], responses=fails(SECURE, NO_SESSION))
def my_tables(service: Service, member: Member) -> list[MyTable]:
    """As mesas em que a conta tem assento.

    Só as ativas, a mais recente primeiro. Traz o que a pessoa já sabe da própria mesa: nunca token, convite nem
    dado de outros jogadores.
    """
    return service.my_tables(member.account_id)


@members.get("/accounts/me/friends", tags=[ACCOUNT], responses=fails(SECURE, NO_SESSION))
def friends(door: Door, member: Member) -> FriendsList:
    """Os amigos e os pedidos de amizade da conta.

    Cada pessoa aparece só com o usuário e o nome para mostrar.
    """
    return friends_list(door.accounts.friends, member.account_id)


@members.post(
    "/accounts/me/friends",
    tags=[ACCOUNT],
    responses=fails(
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
)
def ask_friend(body: FriendRequest, door: Door, member: Member) -> FriendsList:
    """Pede amizade pelo nome de usuário.

    Se a outra pessoa já tinha pedido amizade a esta conta, os dois viram amigos na hora. Responde com a lista
    atualizada.
    """
    door.accounts.friends.ask(member.account_id, body.handle)
    return friends_list(door.accounts.friends, member.account_id)


@members.post(
    "/accounts/me/friends/{account_id}/accept",
    tags=[ACCOUNT],
    responses=fails(
        SECURE,
        NO_SESSION,
        Failure(404, "`friendship_not_found`: não há pedido desta pessoa para esta conta"),
        Failure(409, "`too_many_friends`: uma das duas contas já tem o máximo de amigos"),
    ),
)
def accept_friend(account_id: AccountId, door: Door, member: Member) -> FriendsList:
    """Aceita um pedido de amizade recebido."""
    door.accounts.friends.accept(member.account_id, account_id)
    return friends_list(door.accounts.friends, member.account_id)


@members.delete(
    "/accounts/me/friends/{account_id}",
    tags=[ACCOUNT],
    responses=fails(
        SECURE,
        NO_SESSION,
        Failure(404, "`friendship_not_found`: não há pedido nem amizade com esta pessoa"),
    ),
)
def remove_friend(account_id: AccountId, door: Door, member: Member) -> FriendsList:
    """Recusa, cancela ou desfaz uma amizade.

    Apaga o que existir entre as duas contas (pedido recebido, pedido enviado ou amizade); não avisa a outra.
    """
    door.accounts.friends.remove(member.account_id, account_id)
    return friends_list(door.accounts.friends, member.account_id)


@members.get("/accounts/me/invites", tags=[ACCOUNT], responses=fails(SECURE, NO_SESSION))
def my_invites(invites: Invites, member: Member) -> list[InviteView]:
    """Os convites diretos para mesas que a conta recebeu.

    Só de mesas ainda abertas em que a conta não está, o mais novo primeiro. Traz o título, o anfitrião e
    quantos jogadores já estão, sem nomes e sem o código de convite.
    """
    return invites.received(member.account_id)


@members.post(
    "/accounts/me/invites/{table_id}/accept",
    tags=[ACCOUNT],
    responses=fails(
        BAD_BODY,
        SECURE,
        NO_SESSION,
        Failure(404, "`invite_not_found`: não há convite desta mesa para esta conta"),
        Failure(
            409, "`name_taken`, `table_full` ou `table_ended`: como entrar por convite de link"
        ),
    ),
)
def accept_invite(
    table_id: TableId, body: AcceptInviteRequest, invites: Invites, member: Member
) -> MyTable:
    """Aceita um convite direto e entra na mesa.

    Sem `name`, entra com o nome para mostrar da conta. Em `name_taken` o convite continua valendo e a pessoa
    pode tentar com outro nome.
    """
    return invites.accept(member.account_id, table_id, body.name)


@members.delete(
    "/accounts/me/invites/{table_id}",
    tags=[ACCOUNT],
    responses=fails(
        SECURE,
        NO_SESSION,
        Failure(404, "`invite_not_found`: não há convite desta mesa para esta conta"),
    ),
)
def decline_invite(table_id: TableId, invites: Invites, member: Member) -> Done:
    """Recusa um convite direto.

    Não avisa o anfitrião.
    """
    invites.decline(member.account_id, table_id)
    return Done()


@members.get("/accounts/me/characters", tags=[ACCOUNT], responses=fails(SECURE, NO_SESSION))
def my_characters(library: OwnLibrary, member: Member) -> list[LibraryCharacterView]:
    """A biblioteca de personagens da conta.

    A cópia mais recente primeiro. É privada da conta: nenhuma outra pessoa a lê.
    """
    return library.of(member.account_id)


@members.post(
    "/accounts/me/characters",
    tags=[ACCOUNT],
    status_code=201,
    responses=fails(
        BAD_BODY,
        SECURE,
        NO_SESSION,
        NO_TABLE,
        Failure(401, "`unauthorized`: a conta não tem assento nessa mesa"),
        Failure(404, "`character_not_found`: o personagem não é da conta nessa mesa"),
        Failure(409, "`library_full`: a biblioteca está no teto de 30 personagens"),
    ),
)
def save_character(
    body: SaveCharacterRequest, library: OwnLibrary, member: Member
) -> LibraryCharacterView:
    """Guarda na biblioteca um personagem seu numa mesa.

    Copia o estado de agora: nome, atributos, o texto dos campos da ficha que a pessoa enxerga e o inventário.
    Cada chamada cria uma entrada nova; nada fica ligado ao personagem da mesa.
    """
    return library.save(member.account_id, body.table_id, body.character_id)


@members.put(
    "/accounts/me/characters/{library_id}",
    tags=[ACCOUNT],
    responses=fails(
        BAD_BODY,
        SECURE,
        NO_SESSION,
        Failure(404, "`library_not_found`: não há esse personagem na biblioteca desta conta"),
    ),
)
def edit_character(
    library_id: LibraryId, body: LibraryEdit, library: OwnLibrary, member: Member
) -> LibraryCharacterView:
    """Edita a cópia na biblioteca.

    Troca nome, texto da ficha e inventário. Os atributos não mudam, como na mesa. Não toca nas mesas.
    """
    return library.edit(member.account_id, library_id, body)


@members.delete(
    "/accounts/me/characters/{library_id}",
    tags=[ACCOUNT],
    responses=fails(
        SECURE,
        NO_SESSION,
        Failure(404, "`library_not_found`: não há esse personagem na biblioteca desta conta"),
    ),
)
def delete_character(library_id: LibraryId, library: OwnLibrary, member: Member) -> Done:
    """Apaga a cópia da biblioteca.

    Só a cópia; mesas onde o personagem já foi usado não mudam.
    """
    library.delete(member.account_id, library_id)
    return Done()


@members.post(
    "/accounts/me/characters/{library_id}/fit",
    tags=[ACCOUNT],
    responses=fails(
        BAD_BODY,
        SECURE,
        NO_SESSION,
        NO_TABLE,
        Failure(401, "`unauthorized`: a conta não tem assento nessa mesa"),
        Failure(404, "`library_not_found`: não há esse personagem na biblioteca desta conta"),
        Failure(409, "`table_ended`: a partida foi encerrada"),
    ),
)
def fit_character(
    library_id: LibraryId, body: FitRequest, library: OwnLibrary, member: Member
) -> LibraryFit:
    """Propõe como o personagem da biblioteca cabe numa mesa.

    Não cria nada (é POST só para levar a mesa no corpo): devolve o que preenche o formulário de criação e, em
    `left_out`, o que ficou de fora e por quê. Atributos só vão se o sistema da mesa é o mesmo e os valores
    cabem.
    """
    return library.fit(member.account_id, library_id, body.table_id)


@members.get("/accounts/me/sessions", tags=[ACCOUNT], responses=fails(SECURE, NO_SESSION))
def my_sessions(door: Door, member: Member) -> list[SessionView]:
    """Os aparelhos conectados."""
    return [
        SessionView(
            id=s.id,
            label=s.label,
            created_at=s.created_at,
            last_seen_at=s.last_seen_at,
            current=s.current,
        )
        for s in door.accounts.sessions(member.account_id, member.session_id)
    ]


@members.delete(
    "/accounts/me/sessions/{session_id}",
    tags=[ACCOUNT],
    responses=fails(
        SECURE,
        NO_SESSION,
        Failure(404, "`session_not_found`: a sessão não existe ou é de outra conta"),
    ),
)
def revoke_session(session_id: SessionId, door: Door, member: Member) -> Done:
    """Encerra a sessão de um aparelho."""
    door.accounts.revoke(member.account_id, session_id)
    if session_id == member.session_id:
        door.forget_cookie()
    return Done()


@members.post(
    "/accounts/me/logout-others",
    tags=[ACCOUNT],
    responses=fails(BAD_BODY, SECURE, NO_SESSION, BAD_CREDENTIALS, RATE),
)
def logout_others(body: PasswordConfirm, door: Door, member: Member) -> Done:
    """Sai de todos os outros aparelhos.

    Pede a senha. A sessão atual continua.
    """
    door.accounts.revoke_all(member.account_id, body.password, keep=member.session_id)
    return Done()


@members.post(
    "/accounts/me/password",
    tags=[ACCOUNT],
    responses=fails(BAD_BODY, SECURE, NO_SESSION, BAD_CREDENTIALS, BAD_PASSWORD, RATE),
)
def change_password(body: PasswordChange, door: Door, member: Member) -> Done:
    """Troca a senha.

    Pede a senha atual e encerra as outras sessões.
    """
    door.accounts.change_password(member.account_id, body.current, body.new, keep=member.session_id)
    return Done()


@members.post(
    "/accounts/me/recovery",
    tags=[ACCOUNT],
    responses=fails(BAD_BODY, SECURE, NO_SESSION, BAD_CREDENTIALS, RATE),
)
def new_recovery_code(body: PasswordConfirm, door: Door, member: Member) -> RecoveryCode:
    """Gera outro código de recuperação.

    Pede a senha. O código anterior deixa de valer; o novo só aparece nesta resposta.
    """
    return RecoveryCode(
        recovery_code=door.accounts.renew_recovery_code(member.account_id, body.password)
    )
