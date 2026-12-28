"""O que se sabe de um pedido enquanto ele é atendido: de onde veio, os cabeçalhos e a sessão da conta."""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from email.message import Message
from functools import cached_property

from starlette.requests import HTTPConnection
from starlette.types import Scope

from ..account_api import AccountApi
from ..accounts import Authenticated
from ..auth import AccountPass, Credential, bearer_token
from ..editor import FORWARDING_HEADERS, host_allowed, peer_is_local
from ..secure_connection import Connection

_KEY = "devaneio.exchange"


@dataclass
class Exchange:
    """Um pedido e o que a resposta dele ainda precisa levar (cookie renovado, conexão a fechar)."""

    method: str
    path: str
    peer: str
    headers: Message
    port: int
    accounts: AccountApi | None
    body_read: bool = False
    set_cookie: str | None = field(default=None, init=False)
    is_file: bool = False  # atendido por ``files``, não por uma rota
    answered: bool = False  # a resposta já começou
    crashed: bool = False  # a exceção já foi registrada
    started: float = field(default_factory=time.perf_counter, init=False)

    @cached_property
    def from_this_machine(self) -> bool:
        """A conexão vem de loopback e não passou por proxy ou túnel."""
        forwarded = any(self.headers.get(name) is not None for name in FORWARDING_HEADERS)
        return not forwarded and peer_is_local(self.peer)

    @property
    def local_host(self) -> bool:
        """O ``Host`` é um nome local com a porta do servidor (contra DNS rebinding)."""
        return host_allowed(self.headers.get("Host"), self.port)

    @cached_property
    def connection(self) -> Connection | None:
        """Como a conexão deve ser tratada pelas contas; ``None`` num servidor sem contas."""
        return None if self.accounts is None else self.accounts.connection(self.peer, self.headers)

    @property
    def origin(self) -> str:
        """O endereço de quem chamou: a chave dos limites por origem."""
        return self.peer if self.connection is None else self.connection.origin

    @cached_property
    def session(self) -> Authenticated | None:
        """A sessão da conta pelo cookie; renova o cookie da resposta se preciso. Lê o banco."""
        if self.accounts is None or self.connection is None:
            return None
        found = self.accounts.authenticate(self.method, self.headers, self.connection)
        if found is None:
            return None
        session, token = found
        if session.renew:
            self.set_cookie = self.accounts.start_cookie(token, self.connection)
        return session

    @property
    def credential(self) -> Credential | None:
        """Quem pede acesso à mesa: o token do ``Authorization`` ou, sem ele, a sessão da conta."""
        token = bearer_token(self.headers.get("Authorization"))
        if token is not None:
            return token
        return None if self.session is None else AccountPass(self.session.account_id)

    @property
    def declares_body(self) -> bool:
        """O pedido anunciou um corpo?"""
        lengths = self.headers.get_all("Content-Length") or []
        return (
            "Transfer-Encoding" in self.headers
            or len(lengths) > 1
            or any(length not in ("", "0") for length in lengths)
        )


def open_exchange(scope: Scope, *, port: int, accounts: AccountApi | None) -> Exchange:
    """Cria o ``Exchange`` do pedido e o guarda no ``scope``.

    Os cabeçalhos viram ``Message`` porque ela preserva os repetidos: com o ``Headers`` do Starlette, a origem sairia do
    primeiro ``X-Forwarded-For``, que é o que o cliente escreveu.
    """
    headers = Message()
    for name, value in scope["headers"]:
        headers[name.decode("latin-1")] = value.decode("latin-1")
    client = scope.get("client")
    exchange = Exchange(
        method=scope["method"],
        path=scope["path"],
        peer=client[0] if client else "",
        headers=headers,
        port=port,
        accounts=accounts,
    )
    scope[_KEY] = exchange
    return exchange


def exchange_of(connection: HTTPConnection) -> Exchange:
    """O ``Exchange`` do pedido em curso; serve de dependência das rotas."""
    exchange = connection.scope[_KEY]
    assert isinstance(exchange, Exchange)  # noqa: S101 — só o perímetro escreve nesta chave
    return exchange
