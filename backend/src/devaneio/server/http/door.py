"""A porta das rotas de conta: conexão segura, CSRF e o cookie da sessão (rule 05, item 26)."""

from __future__ import annotations

from fastapi import Request

from ..account_api import AccountApi
from ..accounts import AccountService, Started
from ..devices import device_label
from ..errors import ApiFailure
from ..models import AccountStarted, AccountView
from ..secure_connection import Connection
from .exchange import Exchange, exchange_of


class AccountDoor:
    """As contas vistas por um pedido. ``404`` num servidor sem contas."""

    def __init__(self, exchange: Exchange) -> None:
        if exchange.accounts is None or exchange.connection is None:
            raise ApiFailure(404, "not_found", f"rota desconhecida: {exchange.path}")
        self._exchange = exchange
        self._api: AccountApi = exchange.accounts
        self.accounts: AccountService = self._api.accounts
        self.connection: Connection = exchange.connection

    @classmethod
    def of(cls, request: Request) -> AccountDoor:
        """A porta do pedido em curso, já conferida; serve de dependência das rotas.

        O ``before`` do grupo confere antes de ler o corpo; aqui de novo, para uma rota nova que o esqueça não ficar aberta.
        """
        door = cls(exchange_of(request))
        door.guard()
        return door

    @property
    def device(self) -> str:
        """O rótulo do aparelho de quem pede."""
        return device_label(self._exchange.headers.get("User-Agent"))

    def guard(self) -> None:
        """``403`` sem conexão segura ou, no que muda algo, sem a prova de CSRF."""
        self._api.guard(self._exchange.method, self._exchange.headers, self.connection)

    def start(self, started: Started) -> AccountStarted:
        """Entrega a sessão nova no cookie e a conta no corpo."""
        self._exchange.set_cookie = self._api.start_cookie(started.token, self.connection)
        account = started.account
        return AccountStarted(
            account=AccountView(
                id=account.id, handle=account.handle, display_name=account.display_name
            ),
            recovery_code=started.recovery_code,
        )

    def logout(self) -> None:
        """Revoga a sessão do cookie, se há uma, e apaga o cookie."""
        token = self._api.token(self._exchange.headers)
        if token is not None:
            self.accounts.logout(token)
        self.forget_cookie()

    def forget_cookie(self) -> None:
        """Manda o navegador apagar o cookie da sessão."""
        self._exchange.set_cookie = self._api.end_cookie(self.connection)
