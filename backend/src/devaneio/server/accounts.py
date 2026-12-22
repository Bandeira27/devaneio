"""As contas: cadastro, entrada, sessões, senha e código de recuperação, sem HTTP.

A conta é a pessoa neste servidor; o ``id`` (uuid) vale só neste banco. O token de sessão tem 256 bits e o código de
recuperação 80; os dois só existem no banco como sha256 (entropia alta basta). A senha é do scrypt (``passwords.py``).
Quem chama diz de onde veio o pedido (``origin``, ``local``); decidir se a conexão é segura é do adaptador HTTP.
"""

from __future__ import annotations

import base64
import hmac
import re
import secrets
import uuid
from collections.abc import Callable
from dataclasses import dataclass

from .account_store import AccountRow, AccountStore, SessionRow
from .auth import hash_secret
from .database import Database, StorageBusy
from .errors import ApiFailure
from .friends import Friends
from .models.requests import MAX_NAME, clean_name
from .passwords import LOCKED, Passwords
from .rate_limit import AttemptLimiter

DAY = 24 * 3600.0
IDLE_SESSION = 30 * DAY  # sem uso por tanto tempo, a sessão expira (a contagem recomeça a cada uso)
ABSOLUTE_SESSION = 90 * DAY  # vale no máximo isto desde que foi criada, mesmo em uso
TOUCH_EVERY = 3600.0  # ``last_seen_at`` só é regravado se passou tanto
DEFAULT_MAX_ACCOUNTS = 100
SIGNUP_INVITE_LIFETIME = 7 * 24 * 3600.0  # quanto vale um convite de cadastro
MAX_PENDING_SIGNUP_INVITES = 20  # convites válidos ao mesmo tempo
MAX_LABEL = 60
ORIGIN_FREE = 20  # falhas de entrada de uma origem, com quaisquer nomes, antes de ela esperar
HANDLE = re.compile(r"[a-z0-9_-]{3,24}\Z")
_NO_RECOVERY = hash_secret("sem-conta")  # contra o que se compara quando o usuário não existe


class SignupInvitesFull(Exception):
    """Já há ``MAX_PENDING_SIGNUP_INVITES`` convites de cadastro valendo (só o comando do dono gera convite)."""


class AccountNotFound(Exception):
    """Não há conta com esse nome de usuário (só a redefinição do dono da máquina fala disso)."""


@dataclass(frozen=True)
class AccountInfo:
    """O que se mostra de uma conta: nunca hash."""

    id: str
    handle: str
    display_name: str


@dataclass(frozen=True)
class SignupInviteIssued:
    """Um convite de cadastro novo: o código só aparece aqui, uma vez."""

    code: str
    expires_at: float


@dataclass(frozen=True)
class Started:
    """Uma sessão começada: a conta, o token (só aparece aqui) e, se foi emitido, o código de recuperação novo."""

    account: AccountInfo
    token: str
    recovery_code: str | None


@dataclass(frozen=True)
class Authenticated:
    """Uma sessão válida: de quem é, qual é e se o cookie deve ser renovado (``last_seen_at`` foi regravado)."""

    account_id: str
    session_id: str
    renew: bool


@dataclass(frozen=True)
class SessionInfo:
    """Uma sessão na lista de aparelhos conectados."""

    id: str
    label: str
    created_at: float
    last_seen_at: float
    current: bool


def new_recovery_code() -> str:
    """80 bits aleatórios em 16 caracteres, em quatro grupos (``ABCD-EFGH-IJKL-MNOP``)."""
    raw = base64.b32encode(secrets.token_bytes(10)).decode("ascii")
    return "-".join(raw[i : i + 4] for i in range(0, 16, 4))


def canonical_code(code: str) -> str:
    """O código sem hífens, espaços e diferença de caixa: como é comparado."""
    return "".join(code.split()).replace("-", "").upper()


def _invite_hash(code: str) -> str:
    """O hash de um convite de cadastro digitado como a pessoa quiser (caixa, hífens e espaços não contam)."""
    return hash_secret(canonical_code(code))


def _info(row: AccountRow) -> AccountInfo:
    return AccountInfo(row.id, row.handle, row.display_name)


def _invalid() -> ApiFailure:
    """A falha única para usuário inexistente, senha errada e código errado (não revela qual)."""
    return ApiFailure(401, "invalid_credentials", "usuário ou senha incorretos")


class AccountService:
    """As operações de conta e sessão."""

    def __init__(
        self,
        db: Database,
        *,
        passwords: Passwords | None = None,
        clock: Callable[[], float],
        token_source: Callable[[], str] = lambda: secrets.token_urlsafe(32),
        max_accounts: int = DEFAULT_MAX_ACCOUNTS,
    ) -> None:
        self._store = AccountStore(db)
        self._passwords = passwords or Passwords()
        self._clock = clock
        self._token_source = token_source
        self._max_accounts = max_accounts
        self._limiter = AttemptLimiter(clock)
        self.friends = Friends(db, clock)

    # --- cadastro e entrada ------------------------------------------------------

    def count(self) -> int:
        """Quantas contas existem neste servidor."""
        return self._store.count()

    def signup(
        self,
        handle: str,
        display_name: str,
        password: str,
        *,
        origin: str,
        local: bool,
        signup_code: str | None = None,
        label: str = "",
    ) -> Started:
        """Cria a conta e já abre a primeira sessão; o código de recuperação sai aqui, uma vez.

        Na máquina do servidor (``local``) não pede nada. De fora, exige um convite de cadastro (uso único, com
        validade, gerado por ``issue_signup_invite``): gasta-o junto com a criação da conta, e convite errado, usado
        ou vencido conta para o limite de tentativas da origem. ``409`` se o nome está em uso ou o teto de contas foi
        atingido.
        """
        key = ("signup", origin)
        self._limiter.check(key)
        name = _handle(handle)
        shown = _display_name(display_name)
        if not local and signup_code is None:
            raise ApiFailure(403, "invite_required", "criar conta pede um convite de cadastro")
        now = self._clock()
        invite_hash = None if local or signup_code is None else _invite_hash(signup_code)
        # Convite ruim é recusado antes do scrypt, que é o passo caro: quem chuta códigos não gasta a CPU do servidor.
        if invite_hash is not None and not self._store.invite_is_open(invite_hash, now):
            self._limiter.failed(key)
            raise ApiFailure(401, "invalid_invite", "convite inválido")
        password_hash = self._passwords.hash(password)
        code = new_recovery_code()
        account = AccountRow(
            str(uuid.uuid4()), name, shown, password_hash, hash_secret(canonical_code(code)), now
        )
        token = self._token_source()
        outcome = self._store.create(
            account,
            self._session_row(account.id, token, label, now),
            max_accounts=self._max_accounts,
            invite_hash=invite_hash,
        )
        if outcome == "bad_invite":
            self._limiter.failed(key)
            raise ApiFailure(401, "invalid_invite", "convite inválido")
        if outcome == "taken":
            raise ApiFailure(409, "handle_taken", "esse nome de usuário já está em uso")
        if outcome == "full":
            raise ApiFailure(409, "accounts_full", "este servidor já tem o máximo de contas")
        return Started(_info(account), token, code)

    def issue_signup_invite(self) -> SignupInviteIssued:
        """Gera um convite de cadastro (só o dono do servidor chama): vale uma vez e vence em uma semana.

        ``SignupInvitesFull`` se já há ``MAX_PENDING_SIGNUP_INVITES`` ainda válidos.
        """
        code = new_recovery_code()
        now = self._clock()
        expires_at = now + SIGNUP_INVITE_LIFETIME
        if not self._store.add_invite(
            _invite_hash(code), now, expires_at, max_pending=MAX_PENDING_SIGNUP_INVITES
        ):
            raise SignupInvitesFull
        return SignupInviteIssued(code, expires_at)

    def login(self, handle: str, password: str, *, origin: str, label: str = "") -> Started:
        """Abre uma sessão nova com usuário e senha.

        Usuário inexistente e senha errada respondem igual (e gastam o mesmo cálculo). Falhas seguidas da mesma
        origem passam a esperar (``429``): para o mesmo usuário e, com mais folga, somando todos os usuários, para
        ninguém ocupar as vagas de senha nem testar uma senha comum em muitas contas.
        """
        key = ("login", handle.strip().lower(), origin)
        anywhere = (
            "login-origin",
            origin,
        )  # o acerto não a limpa: uma conta própria não zera a contagem
        self._limiter.check(anywhere)
        self._limiter.check(key)
        row = self._store.by_handle(handle.strip().lower())
        if row is None:
            self._passwords.burn(password)
            self._limiter.failed(key)
            self._limiter.failed(anywhere, free=ORIGIN_FREE)
            raise _invalid()
        if not self._passwords.verify(password, row.password_hash):
            self._limiter.failed(key)
            self._limiter.failed(anywhere, free=ORIGIN_FREE)
            raise _invalid()
        self._limiter.succeeded(key)
        token = self._token_source()
        now = self._clock()
        self._store.add_session(
            self._session_row(row.id, token, label, now), forget_before=now - ABSOLUTE_SESSION
        )
        return Started(_info(row), token, None)

    def logout(self, token: str) -> None:
        """Revoga a sessão do token."""
        self._store.revoke_token(hash_secret(token), self._clock())

    # --- sessão -----------------------------------------------------------------

    def authenticate(self, token: str) -> Authenticated | None:
        """A sessão do token, se vale: existe, não foi revogada, não está ociosa nem passou do teto.

        Regrava ``last_seen_at`` só se passou mais de uma hora (``renew``); assim autenticar quase nunca escreve.
        """
        row = self._store.session_by_token(hash_secret(token))
        if row is None or row.revoked_at is not None:
            return None
        now = self._clock()
        if now - row.last_seen_at > IDLE_SESSION or now - row.created_at > ABSOLUTE_SESSION:
            return None
        renew = now - row.last_seen_at >= TOUCH_EVERY
        if renew:
            try:
                self._store.touch(row.id, now)
            except StorageBusy:
                renew = False  # o próximo pedido tenta de novo; não vale falhar o pedido por isso
        return Authenticated(row.account_id, row.id, renew)

    def account(self, account_id: str) -> AccountInfo:
        """A conta de um id que veio de uma sessão válida."""
        row = self._store.by_id(account_id)
        if row is None:
            raise ApiFailure(401, "unauthorized", "sessão inválida")
        return _info(row)

    def rename(self, account_id: str, display_name: str) -> AccountInfo:
        """Troca o nome para mostrar da conta (o usuário, que é o jeito de entrar, não muda)."""
        shown = _display_name(display_name)
        if not self._store.rename(account_id, shown):
            raise ApiFailure(401, "unauthorized", "sessão inválida")
        return self.account(account_id)

    def sessions(self, account_id: str, current: str | None) -> list[SessionInfo]:
        """Os aparelhos conectados da conta, com o atual marcado."""
        return [
            SessionInfo(r.id, r.label, r.created_at, r.last_seen_at, r.id == current)
            for r in self._store.sessions_of(account_id)
            if self._alive(r)
        ]

    def revoke(self, account_id: str, session_id: str) -> None:
        """Encerra uma sessão da conta; ``404`` se não é dela."""
        if not self._store.revoke(account_id, session_id, self._clock()):
            raise ApiFailure(404, "session_not_found", "sessão não encontrada")

    def revoke_all(self, account_id: str, password: str, *, keep: str | None) -> None:
        """Encerra todas as sessões, menos ``keep``; pede a senha."""
        self._confirm(account_id, password)
        self._store.revoke_others(account_id, keep, self._clock())

    # --- senha e recuperação ------------------------------------------------------

    def change_password(self, account_id: str, current: str, new: str, *, keep: str | None) -> None:
        """Troca a senha (pede a atual) e encerra as outras sessões."""
        self._confirm(account_id, current)
        self._store.set_password(
            account_id, self._passwords.hash(new), keep=keep, now=self._clock()
        )

    def renew_recovery_code(self, account_id: str, password: str) -> str:
        """Gera outro código de recuperação (pede a senha); o anterior deixa de valer."""
        self._confirm(account_id, password)
        code = new_recovery_code()
        self._store.set_recovery(account_id, hash_secret(canonical_code(code)))
        return code

    def recover(
        self, handle: str, code: str, new_password: str, *, origin: str, label: str = ""
    ) -> Started:
        """Usa o código de recuperação: senha nova, todas as sessões encerradas, código novo e uma sessão nova.

        O código vale uma vez. Usuário inexistente e código errado respondem igual e contam para o limite.
        """
        name = handle.strip().lower()
        key = ("recover", name, origin)
        self._limiter.check(key)
        row = self._store.by_handle(name)
        offered = hash_secret(canonical_code(code))
        expected = _NO_RECOVERY if row is None else row.recovery_hash
        matches = hmac.compare_digest(offered, expected)  # sempre compara, exista a conta ou não
        if row is None or not matches:
            self._limiter.failed(key)
            raise _invalid()
        password_hash = self._passwords.hash(new_password)  # senha fraca recusa sem gastar o código
        fresh = new_recovery_code()
        token = self._token_source()
        now = self._clock()
        used = self._store.consume_recovery(
            row.id,
            row.recovery_hash,
            password_hash=password_hash,
            new_recovery_hash=hash_secret(canonical_code(fresh)),
            session=self._session_row(row.id, token, label, now),
            now=now,
        )
        if not used:  # outro pedido gastou o mesmo código antes
            self._limiter.failed(key)
            raise _invalid()
        self._limiter.succeeded(key)
        return Started(_info(row), token, fresh)

    def reset(self, handle: str) -> str:
        """A redefinição do dono da máquina: tranca a senha, encerra as sessões e devolve um código novo de uso único.

        Quem tem o código define a senha nova por ``recover``. ``AccountNotFound`` se o usuário não existe.
        """
        row = self._store.by_handle(handle.strip().lower())
        if row is None:
            raise AccountNotFound(handle)
        code = new_recovery_code()
        self._store.lock(row.id, hash_secret(canonical_code(code)), self._clock())
        return code

    # --- apoio -------------------------------------------------------------------

    def _confirm(self, account_id: str, password: str) -> None:
        """Confere a senha de quem já tem sessão; falhas seguidas esperam (chave só da conta)."""
        key = ("password", account_id)
        self._limiter.check(key)
        row = self._store.by_id(account_id)
        if row is None or not self._passwords.verify(password, row.password_hash):
            self._limiter.failed(key)
            raise _invalid()
        self._limiter.succeeded(key)

    def _alive(self, row: SessionRow) -> bool:
        now = self._clock()
        return now - row.last_seen_at <= IDLE_SESSION and now - row.created_at <= ABSOLUTE_SESSION

    def _session_row(self, account_id: str, token: str, label: str, now: float) -> SessionRow:
        return SessionRow(
            str(uuid.uuid4()), account_id, hash_secret(token), _label(label), now, now, None
        )


def _handle(raw: str) -> str:
    handle = raw.strip().lower()
    if not handle.isascii() or HANDLE.match(handle) is None:
        raise ApiFailure(
            422,
            "bad_handle",
            "o nome de usuário usa de 3 a 24 letras minúsculas, números, hífen ou sublinhado",
        )
    return handle


def _display_name(raw: str) -> str:
    try:
        cleaned = clean_name(raw)
    except ValueError as exc:
        raise ApiFailure(422, "bad_display_name", str(exc)) from None
    if not isinstance(cleaned, str) or not 1 <= len(cleaned) <= MAX_NAME:
        raise ApiFailure(
            422, "bad_display_name", f"o nome de exibição tem de 1 a {MAX_NAME} caracteres"
        )
    return cleaned


def _label(raw: str) -> str:
    return "".join(ch for ch in " ".join(raw.split()) if ch.isprintable())[:MAX_LABEL]


__all__ = ["LOCKED", "AccountInfo", "AccountService", "Authenticated", "Started"]
