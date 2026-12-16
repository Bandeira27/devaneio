"""A API das contas: corpos de entrada (limites largos; a regra de cada campo é do serviço) e respostas.

Nenhuma resposta traz o token da sessão (ele vai só no cookie ``HttpOnly``) nem hash de senha ou de código.
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field

from devaneio.game import Phase, Role
from devaneio.schema import Id, StrictModel

from .requests import InviteCode, PlayerName

MAX_FIELD = 512  # teto só para o campo não crescer; o serviço aplica os limites de verdade

type Text = Annotated[str, Field(max_length=MAX_FIELD)]


class SignupRequest(StrictModel):
    """Criar conta. De fora da máquina do servidor, ``signup_code`` (um convite de cadastro, que o dono do servidor gera) é a autorização."""

    handle: Text
    display_name: Text
    password: Text
    signup_code: InviteCode | None = None


class SignupInviteCreated(StrictModel):
    """Um convite de cadastro novo, entregue uma única vez: o código (de uso único) e quando ele vence (segundos desde 1970)."""

    code: str
    expires_at: float


class LoginRequest(StrictModel):
    """Entrar com usuário e senha."""

    handle: Text
    password: Text


class RecoverRequest(StrictModel):
    """Usar o código de recuperação para definir uma senha nova."""

    handle: Text
    code: Text
    password: Text


class PasswordChange(StrictModel):
    """Trocar a senha: a atual e a nova."""

    current: Text
    new: Text


class PasswordConfirm(StrictModel):
    """A senha, para confirmar uma operação sensível."""

    password: Text


class AccountView(StrictModel):
    """A conta de quem está logado."""

    id: str
    handle: str
    display_name: str


class AccountStarted(StrictModel):
    """Uma sessão começada: a conta e, quando foi emitido, o código de recuperação (que só aparece aqui)."""

    account: AccountView
    recovery_code: str | None = None


class RecoveryCode(StrictModel):
    """Um código de recuperação novo (só aparece aqui; o anterior deixou de valer)."""

    recovery_code: str


class SessionView(StrictModel):
    """Um aparelho conectado: de quando, visto por último e se é o que está pedindo."""

    id: str
    label: str
    created_at: float
    last_seen_at: float
    current: bool


class Done(StrictModel):
    """Resposta de quem só faz algo e não devolve dado."""

    ok: bool = True


class MyTable(StrictModel):
    """Uma mesa em que a conta tem assento, como a lista "minhas mesas" a mostra.

    Só o que a pessoa já sabe da própria mesa: nunca token, convite nem dado de outros jogadores. ``campaign_id`` vem
    vazio se a campanha saiu do catálogo (a mesa continua existindo).
    """

    table_id: Id
    campaign_id: str | None
    title: str
    role: Role
    player_id: Id
    player_name: str
    phase: Phase
    updated_at: float


class RenameRequest(StrictModel):
    """Trocar o nome para mostrar da conta."""

    display_name: Text


class FriendView(StrictModel):
    """Uma pessoa na lista de amigos: só o usuário e o nome para mostrar."""

    id: Id
    handle: str
    display_name: str


class FriendsList(StrictModel):
    """Os amigos da conta e os pedidos: os que ela recebeu e os que enviou, cada lista por ordem de usuário."""

    friends: list[FriendView]
    incoming: list[FriendView]
    outgoing: list[FriendView]


class FriendRequest(StrictModel):
    """Pedir amizade pelo nome de usuário exato."""

    handle: Text


class InviteView(StrictModel):
    """Um convite direto recebido: o que a pessoa vê antes de entrar (título, anfitrião e quantos já estão)."""

    table_id: Id
    title: str
    host_name: str
    players: int
    created_at: float


class TableInviteView(StrictModel):
    """Um convite pendente, na visão do anfitrião: a conta convidada."""

    account_id: Id
    handle: str
    display_name: str
    created_at: float


class InviteRequest(StrictModel):
    """Convidar uma conta (amiga do anfitrião) para a mesa."""

    account_id: Id


class AcceptInviteRequest(StrictModel):
    """Aceitar um convite: o nome na mesa, se a pessoa não quer o nome para mostrar da conta."""

    name: PlayerName | None = None
