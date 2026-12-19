"""O banco das contas e das sessões: só consultas, sem regra.

Cada operação é uma transação curta (``Database.read`` ou ``write``). A regra (limites, senha, expiração) mora em
``accounts.py``. Aqui as linhas viram dados simples, para o ORM não vazar para fora.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session

from .database import Database
from .orm import Account, AccountSession, SignupInvite
from .passwords import LOCKED


@dataclass(frozen=True)
class AccountRow:
    """Uma conta como está no banco."""

    id: str
    handle: str
    display_name: str
    password_hash: str
    recovery_hash: str
    created_at: float


@dataclass(frozen=True)
class SessionRow:
    """Uma sessão como está no banco."""

    id: str
    account_id: str
    token_hash: str
    label: str
    created_at: float
    last_seen_at: float
    revoked_at: float | None


def _account(row: Account) -> AccountRow:
    return AccountRow(
        row.id, row.handle, row.display_name, row.password_hash, row.recovery_hash, row.created_at
    )


def _session(row: AccountSession) -> SessionRow:
    return SessionRow(
        row.id,
        row.account_id,
        row.token_hash,
        row.label,
        row.created_at,
        row.last_seen_at,
        row.revoked_at,
    )


def _new_session(row: SessionRow) -> AccountSession:
    return AccountSession(
        id=row.id,
        account_id=row.account_id,
        token_hash=row.token_hash,
        label=row.label,
        created_at=row.created_at,
        last_seen_at=row.last_seen_at,
        revoked_at=row.revoked_at,
    )


class AccountStore:
    """Lê e grava contas e sessões."""

    def __init__(self, db: Database) -> None:
        self._db = db

    def count(self) -> int:
        """Quantas contas existem."""
        return self._db.read(
            lambda session: session.scalar(select(func.count()).select_from(Account)) or 0
        )

    def create(
        self,
        account: AccountRow,
        session: SessionRow,
        *,
        max_accounts: int,
        invite_hash: str | None = None,
    ) -> Literal["ok", "taken", "full", "bad_invite"]:
        """Grava a conta e a primeira sessão numa transação só.

        ``taken`` se o nome de usuário já existe, ``full`` se o teto de contas já foi atingido. Com ``invite_hash``, o
        convite de cadastro é conferido e gasto na mesma transação: ``bad_invite`` se não existe, já foi usado ou
        venceu, e um cadastro recusado por outro motivo não gasta o convite. A transação de escrita é exclusiva,
        então conferir e inserir não tem outro escritor no meio.
        """

        def work(db: Session) -> Literal["ok", "taken", "full", "bad_invite"]:
            invite = None
            if invite_hash is not None:
                invite = db.scalar(
                    select(SignupInvite).where(SignupInvite.code_hash == invite_hash)
                )
                if (
                    invite is None
                    or invite.used_at is not None
                    or invite.expires_at <= account.created_at
                ):
                    return "bad_invite"
            if (db.scalar(select(func.count()).select_from(Account)) or 0) >= max_accounts:
                return "full"
            if db.scalar(select(Account.id).where(Account.handle == account.handle)) is not None:
                return "taken"
            if invite is not None:
                invite.used_at = account.created_at
            db.add(
                Account(
                    id=account.id,
                    handle=account.handle,
                    display_name=account.display_name,
                    password_hash=account.password_hash,
                    recovery_hash=account.recovery_hash,
                    created_at=account.created_at,
                )
            )
            db.flush()  # a conta antes da sessão, por causa da chave estrangeira
            db.add(_new_session(session))
            return "ok"

        return self._db.write(work)

    def add_invite(
        self, code_hash: str, now: float, expires_at: float, *, max_pending: int
    ) -> bool:
        """Grava um convite de cadastro; ``False`` se já há ``max_pending`` ainda válidos (usados e vencidos não contam)."""

        def work(db: Session) -> bool:
            pending = db.scalar(
                select(func.count())
                .select_from(SignupInvite)
                .where(SignupInvite.used_at.is_(None), SignupInvite.expires_at > now)
            )
            if (pending or 0) >= max_pending:
                return False
            db.add(
                SignupInvite(
                    id=code_hash[:32], code_hash=code_hash, created_at=now, expires_at=expires_at
                )
            )
            return True

        return self._db.write(work)

    def invite_is_open(self, invite_hash: str, now: float) -> bool:
        """O convite de cadastro existe, não foi usado e não venceu? Só leitura: quem gasta é ``create``."""

        def work(db: Session) -> bool:
            invite = db.scalar(select(SignupInvite).where(SignupInvite.code_hash == invite_hash))
            return invite is not None and invite.used_at is None and invite.expires_at > now

        return self._db.read(work)

    def by_handle(self, handle: str) -> AccountRow | None:
        """A conta de um nome de usuário (já em minúsculas), ou ``None``."""

        def work(db: Session) -> AccountRow | None:
            row = db.scalar(select(Account).where(Account.handle == handle))
            return None if row is None else _account(row)

        return self._db.read(work)

    def by_id(self, account_id: str) -> AccountRow | None:
        """A conta de um id, ou ``None``."""

        def work(db: Session) -> AccountRow | None:
            row = db.get(Account, account_id)
            return None if row is None else _account(row)

        return self._db.read(work)

    def session_by_token(self, token_hash: str) -> SessionRow | None:
        """A sessão de um hash de token, ou ``None``."""

        def work(db: Session) -> SessionRow | None:
            row = db.scalar(select(AccountSession).where(AccountSession.token_hash == token_hash))
            return None if row is None else _session(row)

        return self._db.read(work)

    def sessions_of(self, account_id: str) -> list[SessionRow]:
        """As sessões não revogadas de uma conta, da mais antiga para a mais nova."""

        def work(db: Session) -> list[SessionRow]:
            rows = db.scalars(
                select(AccountSession)
                .where(AccountSession.account_id == account_id, AccountSession.revoked_at.is_(None))
                .order_by(AccountSession.created_at, AccountSession.id)
            )
            return [_session(r) for r in rows]

        return self._db.read(work)

    def add_session(self, session: SessionRow, *, forget_before: float) -> None:
        """Grava uma sessão nova e apaga as mortas da mesma conta (revogadas ou sem uso desde ``forget_before``)."""

        def work(db: Session) -> None:
            db.execute(
                delete(AccountSession).where(
                    AccountSession.account_id == session.account_id,
                    or_(
                        AccountSession.revoked_at.is_not(None),
                        AccountSession.last_seen_at < forget_before,
                    ),
                )
            )
            db.add(_new_session(session))

        self._db.write(work)

    def touch(self, session_id: str, now: float) -> None:
        """Marca a sessão como vista agora."""
        self._db.write(
            lambda db: db.execute(
                update(AccountSession)
                .where(AccountSession.id == session_id)
                .values(last_seen_at=now)
            )
        )

    def revoke(self, account_id: str, session_id: str, now: float) -> bool:
        """Revoga uma sessão da conta; ``False`` se ela não existe, é de outra conta ou já estava revogada."""

        def work(db: Session) -> bool:
            revoked = db.scalar(
                update(AccountSession)
                .where(
                    AccountSession.id == session_id,
                    AccountSession.account_id == account_id,
                    AccountSession.revoked_at.is_(None),
                )
                .values(revoked_at=now)
                .returning(AccountSession.id)
            )
            return revoked is not None

        return self._db.write(work)

    def revoke_token(self, token_hash: str, now: float) -> None:
        """Revoga a sessão de um token (sair)."""
        self._db.write(
            lambda db: db.execute(
                update(AccountSession)
                .where(AccountSession.token_hash == token_hash, AccountSession.revoked_at.is_(None))
                .values(revoked_at=now)
            )
        )

    def set_password(
        self, account_id: str, password_hash: str, *, keep: str | None, now: float
    ) -> None:
        """Troca a senha e revoga as outras sessões da conta (``keep`` sobrevive)."""

        def work(db: Session) -> None:
            db.execute(
                update(Account).where(Account.id == account_id).values(password_hash=password_hash)
            )
            _revoke_others(db, account_id, keep, now)

        self._db.write(work)

    def set_recovery(self, account_id: str, recovery_hash: str) -> None:
        """Troca o código de recuperação."""
        self._db.write(
            lambda db: db.execute(
                update(Account).where(Account.id == account_id).values(recovery_hash=recovery_hash)
            )
        )

    def revoke_others(self, account_id: str, keep: str | None, now: float) -> None:
        """Revoga todas as sessões da conta, menos ``keep``."""
        self._db.write(lambda db: _revoke_others(db, account_id, keep, now))

    def consume_recovery(
        self,
        account_id: str,
        old_hash: str,
        *,
        password_hash: str,
        new_recovery_hash: str,
        session: SessionRow,
        now: float,
    ) -> bool:
        """Usa o código de recuperação: senha nova, código novo, todas as sessões revogadas e uma sessão nova.

        ``False`` (sem mudar nada) se o código guardado já não é ``old_hash``: dois pedidos com o mesmo código
        não passam os dois, porque a troca confere o hash dentro da própria transação.
        """

        def work(db: Session) -> bool:
            updated = db.scalar(
                update(Account)
                .where(Account.id == account_id, Account.recovery_hash == old_hash)
                .values(password_hash=password_hash, recovery_hash=new_recovery_hash)
                .returning(Account.id)
            )
            if updated is None:
                return False
            _revoke_others(db, account_id, None, now)
            db.add(_new_session(session))
            return True

        return self._db.write(work)

    def rename(self, account_id: str, display_name: str) -> bool:
        """Troca o nome para mostrar; ``False`` se a conta não existe."""
        return (
            self._db.write(
                lambda db: db.scalar(
                    update(Account)
                    .where(Account.id == account_id)
                    .values(display_name=display_name)
                    .returning(Account.id)
                )
            )
            is not None
        )

    def lock(self, account_id: str, recovery_hash: str, now: float) -> None:
        """Tranca a senha (``!``), troca o código e revoga todas as sessões: a redefinição feita pelo dono da máquina."""

        def work(db: Session) -> None:
            db.execute(
                update(Account)
                .where(Account.id == account_id)
                .values(password_hash=LOCKED, recovery_hash=recovery_hash)
            )
            _revoke_others(db, account_id, None, now)

        self._db.write(work)


def _revoke_others(db: Session, account_id: str, keep: str | None, now: float) -> None:
    statement = update(AccountSession).where(
        AccountSession.account_id == account_id, AccountSession.revoked_at.is_(None)
    )
    if keep is not None:
        statement = statement.where(AccountSession.id != keep)
    db.execute(statement.values(revoked_at=now))
