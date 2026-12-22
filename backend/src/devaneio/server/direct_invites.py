"""Convite direto para a mesa (fatia 3b das contas): o anfitrião chama um amigo, que aceita ou recusa.

O convite é da conta para a conta: não leva o código da mesa e entrar por ele não o consome nem o revela. Quem convida é
o anfitrião logado na conta, e só convida amigo. A linha do convite não vence sozinha; o que fica velho (mesa encerrada ou
arquivada, conta que já tem assento) é ignorado na leitura, e a amizade desfeita apaga os convites entre as duas contas
(``friends.py``). Aceitar usa ``TableService.join_by_invitation``: as mesmas conferências de entrar, sem o código.
"""

from __future__ import annotations

from collections.abc import Callable

from pydantic import ValidationError
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from devaneio.game import TableMeta, seated

from .accounts import AccountService
from .app import MAX_PLAYERS, TableService
from .auth import Credential
from .errors import ApiFailure
from .models import InviteView, MyTable, TableInviteView
from .my_tables import titles_by_path
from .orm import Account, TableInvite
from .turns import authenticate

MAX_PENDING_RECEIVED = (
    20  # convites pendentes por conta: contém convite em massa sem precisar de "bloquear"
)


def _failure(status: int, code: str, message: str) -> ApiFailure:
    return ApiFailure(status, code, message)


def _not_found() -> ApiFailure:
    return _failure(404, "invite_not_found", "não há esse convite")


class DirectInvites:
    """Convidar amigos para a mesa e responder aos convites."""

    def __init__(
        self, service: TableService, accounts: AccountService, clock: Callable[[], float]
    ) -> None:
        self._service = service
        self._accounts = accounts
        self._clock = clock
        self._db = service.storage.database

    # --- anfitrião ---------------------------------------------------------------

    def invite(self, table_id: str, credential: Credential, account_id: str) -> None:
        """O anfitrião (com conta) convida uma conta amiga dele."""
        if not self._service.storage.exists(table_id):
            raise _failure(404, "table_not_found", "mesa não encontrada")
        with self._service.storage.lock(table_id):
            table, host = self._host(table_id, credential)
            if table.phase == "ended":
                raise _failure(409, "table_ended", "a partida foi encerrada")
            if not self._accounts.friends.are_friends(host, account_id):
                raise _failure(409, "not_a_friend", "só amigos podem ser convidados")
            if any(p.account_id == account_id for p in table.players.values()):
                raise _failure(409, "already_seated", "essa pessoa já está na mesa")
            pending = self._table_rows(table_id, table)
            if any(row.account_id == account_id for row in pending):
                raise _failure(409, "invite_pending", "essa pessoa já foi convidada")
            if seated(table.players) + len(pending) >= MAX_PLAYERS:
                raise _failure(
                    409,
                    "table_full",
                    f"a mesa já tem {MAX_PLAYERS} lugares, entre jogadores e convites",
                )
            if len(self.received(account_id)) >= MAX_PENDING_RECEIVED:
                raise _failure(
                    409, "too_many_invites", "essa pessoa não pode receber mais convites agora"
                )
            now = self._clock()
            self._db.write(
                lambda db: db.add(
                    TableInvite(
                        table_id=table_id, account_id=account_id, invited_by=host, created_at=now
                    )
                )
            )

    # ``pending`` e ``cancel`` não pegam o lock da mesa: só leem, ou apagam uma linha por chave numa operação atômica.
    def pending(self, table_id: str, credential: Credential) -> list[TableInviteView]:
        """Os convites pendentes da mesa, para o anfitrião."""
        if not self._service.storage.exists(table_id):
            raise _failure(404, "table_not_found", "mesa não encontrada")
        table, _ = self._host(table_id, credential)
        return self._table_rows(table_id, table)

    def cancel(self, table_id: str, credential: Credential, account_id: str) -> None:
        """O anfitrião cancela um convite pendente."""
        if not self._service.storage.exists(table_id):
            raise _failure(404, "table_not_found", "mesa não encontrada")
        self._host(table_id, credential)
        self._delete(table_id, account_id)

    # --- convidado ---------------------------------------------------------------

    def received(self, account_id: str) -> list[InviteView]:
        """Os convites que a conta tem para mesas ainda abertas em que ela não está, o mais novo primeiro."""

        def read(db: Session) -> list[TableInvite]:
            rows = db.scalars(select(TableInvite).where(TableInvite.account_id == account_id))
            return list(rows)

        rows = self._db.read(read)
        records = self._service.storage.active_records([row.table_id for row in rows])
        titles = titles_by_path(self._service.catalog)
        found: list[InviteView] = []
        for row in sorted(rows, key=lambda r: r.created_at, reverse=True):
            record = records.get(row.table_id)
            meta = _meta(record.meta) if record is not None else None
            if record is None or meta is None or meta.phase == "ended":
                continue
            if any(p.account_id == account_id for p in meta.players.values()):
                continue
            campaign = titles.get(record.campaign_path)
            host = next((p.name for p in meta.players.values() if p.role == "host"), "")
            found.append(
                InviteView(
                    table_id=row.table_id,
                    title="Campanha removida" if campaign is None else campaign.title,
                    host_name=host,
                    players=len(meta.players),
                    created_at=row.created_at,
                )
            )
        return found

    def accept(self, account_id: str, table_id: str, name: str | None) -> MyTable:
        """Entra na mesa com o assento da conta; sem ``name``, usa o nome para mostrar da conta."""
        if not any(invite.table_id == table_id for invite in self.received(account_id)):
            raise _not_found()
        chosen = name if name is not None else self._accounts.account(account_id).display_name
        self._service.join_by_invitation(
            table_id, chosen, account_id, lambda: self._take(table_id, account_id)
        )
        return next(
            mine for mine in self._service.my_tables(account_id) if mine.table_id == table_id
        )

    def decline(self, account_id: str, table_id: str) -> None:
        """Recusa um convite, sem avisar o anfitrião."""
        self._delete(table_id, account_id)

    # --- por dentro --------------------------------------------------------------

    def _host(self, table_id: str, credential: Credential) -> tuple[TableMeta, str]:
        """A mesa e a conta do anfitrião que pede; 403 se não é anfitrião ou não tem conta."""
        table, _, player = authenticate(self._service.load_session(table_id), credential)
        if player.role != "host":
            raise _failure(403, "forbidden", "só o anfitrião convida amigos")
        if player.account_id is None:
            raise _failure(
                403,
                "account_required",
                "para convidar amigos o anfitrião precisa estar com a conta",
            )
        return table, player.account_id

    def _table_rows(self, table_id: str, table: TableMeta) -> list[TableInviteView]:
        if table.phase == "ended":
            return []
        seated = {p.account_id for p in table.players.values()}

        def read(db: Session) -> list[TableInviteView]:
            rows = db.execute(
                select(TableInvite, Account)
                .join(Account, Account.id == TableInvite.account_id)
                .where(TableInvite.table_id == table_id)
                .order_by(TableInvite.created_at)
            )
            return [
                TableInviteView(
                    account_id=account.id,
                    handle=account.handle,
                    display_name=account.display_name,
                    created_at=invite.created_at,
                )
                for invite, account in rows
                if account.id not in seated
            ]

        return self._db.read(read)

    def _take(self, table_id: str, account_id: str) -> bool:
        """Apaga a linha do convite; ``True`` se ela existia (a operação é atômica: só um pedido a leva)."""
        removed = self._db.write(
            lambda db: db.execute(
                delete(TableInvite)
                .where(TableInvite.table_id == table_id, TableInvite.account_id == account_id)
                .returning(TableInvite.table_id)
            ).all()
        )
        return bool(removed)

    def _delete(self, table_id: str, account_id: str) -> None:
        if not self._take(table_id, account_id):
            raise _not_found()


def _meta(raw: str) -> TableMeta | None:
    try:
        return TableMeta.model_validate_json(raw)
    except ValidationError:
        return None
