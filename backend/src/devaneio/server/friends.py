"""Amigos com aceite entre contas (a fatia 3a das contas), sem HTTP.

Uma pessoa pede pelo usuário exato; a outra aceita ou recusa. Um par tem no máximo uma linha, em qualquer ordem, e quem
escreve confere isso na mesma transação exclusiva. Recusar, cancelar e remover apagam a linha: não há histórico. Quem é
amigo vê só o usuário e o nome para mostrar do outro.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from sqlalchemy import ColumnElement, and_, delete, func, or_, select, update
from sqlalchemy.orm import Session

from .database import Database
from .errors import ApiFailure
from .orm import Account, Friendship, TableInvite
from .rate_limit import AttemptLimiter

MAX_FRIENDS = 100
MAX_PENDING = 20  # pedidos enviados ainda sem resposta, por conta
_PENDING = "pending"
_ACCEPTED = "accepted"


@dataclass(frozen=True)
class Person:
    """O que um amigo, ou quem pede, vê da conta: nunca hash, nunca mesas."""

    id: str
    handle: str
    display_name: str


@dataclass(frozen=True)
class FriendsView:
    """Os amigos, os pedidos que a conta recebeu e os que enviou (cada lista por usuário)."""

    friends: list[Person]
    incoming: list[Person]
    outgoing: list[Person]


def _not_found() -> ApiFailure:
    return ApiFailure(404, "friendship_not_found", "não há esse pedido ou essa amizade")


def _between(a: str, b: str) -> ColumnElement[bool]:
    return or_(
        and_(Friendship.requester_id == a, Friendship.addressee_id == b),
        and_(Friendship.requester_id == b, Friendship.addressee_id == a),
    )


def _count(db: Session, account_id: str, status: str) -> int:
    mine = or_(Friendship.requester_id == account_id, Friendship.addressee_id == account_id)
    return (
        db.scalar(
            select(func.count()).select_from(Friendship).where(mine, Friendship.status == status)
        )
        or 0
    )


class Friends:
    """Pedidos e amizades das contas."""

    def __init__(self, db: Database, clock: Callable[[], float]) -> None:
        self._db = db
        self._clock = clock
        self._limiter = AttemptLimiter(clock)

    def of(self, account_id: str) -> FriendsView:
        """Os amigos e os pedidos da conta, cada lista em ordem de usuário."""

        def read(db: Session) -> FriendsView:
            rows = db.execute(
                select(Friendship, Account)
                .join(
                    Account,
                    or_(
                        and_(
                            Friendship.requester_id == account_id,
                            Account.id == Friendship.addressee_id,
                        ),
                        and_(
                            Friendship.addressee_id == account_id,
                            Account.id == Friendship.requester_id,
                        ),
                    ),
                )
                .where(
                    or_(
                        Friendship.requester_id == account_id, Friendship.addressee_id == account_id
                    )
                )
                .order_by(Account.handle)
            )
            friends: list[Person] = []
            incoming: list[Person] = []
            outgoing: list[Person] = []
            for link, other in rows:
                person = Person(other.id, other.handle, other.display_name)
                if link.status == _ACCEPTED:
                    friends.append(person)
                elif link.requester_id == account_id:
                    outgoing.append(person)
                else:
                    incoming.append(person)
            return FriendsView(friends, incoming, outgoing)

        return self._db.read(read)

    def are_friends(self, a: str, b: str) -> bool:
        """As duas contas são amigas (pedido ainda pendente não conta)?"""
        return self._db.read(
            lambda db: (
                db.scalar(
                    select(Friendship.status).where(_between(a, b), Friendship.status == _ACCEPTED)
                )
                is not None
            )
        )

    def ask(self, account_id: str, handle: str) -> None:
        """Pede amizade pelo usuário exato; se a outra pessoa já tinha pedido, os dois viram amigos."""
        key = ("friend-ask", account_id)
        self._limiter.check(key)
        shown = handle.strip().lower()
        now = self._clock()

        def write(db: Session) -> str | None:
            other = db.scalar(select(Account.id).where(Account.handle == shown))
            if other is None:
                return "account_not_found"
            if other == account_id:
                return "friend_self"
            link = db.scalar(select(Friendship).where(_between(account_id, other)))
            if link is not None:
                if link.status == _ACCEPTED:
                    return "already_friends"
                if link.requester_id == account_id:
                    return "request_pending"
                return self._accept(db, link)
            if _count(db, account_id, _ACCEPTED) >= MAX_FRIENDS:
                return "too_many_friends"
            sent = db.scalar(
                select(func.count())
                .select_from(Friendship)
                .where(Friendship.requester_id == account_id, Friendship.status == _PENDING)
            )
            if (sent or 0) >= MAX_PENDING:
                return "too_many_requests"
            db.add(
                Friendship(
                    requester_id=account_id, addressee_id=other, status=_PENDING, created_at=now
                )
            )
            return None

        problem = self._db.write(write)
        if problem == "account_not_found":
            self._limiter.failed(key)
        if problem is not None:
            raise _FAILURES[problem]

    def accept(self, account_id: str, requester_id: str) -> None:
        """Aceita o pedido que ``requester_id`` mandou a esta conta."""

        def write(db: Session) -> str | None:
            link = db.scalar(
                select(Friendship).where(
                    Friendship.requester_id == requester_id,
                    Friendship.addressee_id == account_id,
                    Friendship.status == _PENDING,
                )
            )
            return "friendship_not_found" if link is None else self._accept(db, link)

        problem = self._db.write(write)
        if problem is not None:
            raise _FAILURES[problem]

    def remove(self, account_id: str, other_id: str) -> None:
        """Recusa, cancela ou remove, conforme o que existe entre as duas contas."""

        def write(db: Session) -> list[object]:
            # Sem amizade, os convites diretos entre as duas contas também caem (mesma transação).
            db.execute(
                delete(TableInvite).where(
                    or_(
                        and_(
                            TableInvite.invited_by == account_id, TableInvite.account_id == other_id
                        ),
                        and_(
                            TableInvite.invited_by == other_id, TableInvite.account_id == account_id
                        ),
                    )
                )
            )
            gone = db.execute(
                delete(Friendship)
                .where(_between(account_id, other_id))
                .returning(Friendship.status)
            )
            return list(gone.all())

        removed = self._db.write(write)
        if not removed:
            raise _not_found()

    @staticmethod
    def _accept(db: Session, link: Friendship) -> str | None:
        """Vira amizade se as duas contas ainda têm vaga; devolve o motivo da recusa, se houver."""
        if _count(db, link.requester_id, _ACCEPTED) >= MAX_FRIENDS or (
            _count(db, link.addressee_id, _ACCEPTED) >= MAX_FRIENDS
        ):
            return "too_many_friends"
        db.execute(
            update(Friendship)
            .where(
                Friendship.requester_id == link.requester_id,
                Friendship.addressee_id == link.addressee_id,
            )
            .values(status=_ACCEPTED)
        )
        return None


_FAILURES = {
    "account_not_found": ApiFailure(404, "account_not_found", "não há conta com esse usuário"),
    "friend_self": ApiFailure(422, "friend_self", "você não pode pedir amizade a si mesmo"),
    "already_friends": ApiFailure(409, "already_friends", "vocês já são amigos"),
    "request_pending": ApiFailure(409, "request_pending", "você já pediu amizade a essa pessoa"),
    "too_many_friends": ApiFailure(409, "too_many_friends", f"o limite é de {MAX_FRIENDS} amigos"),
    "too_many_requests": ApiFailure(
        409, "too_many_requests", f"o limite é de {MAX_PENDING} pedidos esperando resposta"
    ),
    "friendship_not_found": _not_found(),
}
