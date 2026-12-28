"""O que vale para todo pedido, com ou sem rota: a guarda de lugar e os cabeçalhos da resposta (rule 05, itens 14 e 25)."""

from __future__ import annotations

import asyncio
import sys
import time
from datetime import datetime

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from ..accesslog import access_line, use_color
from ..account_api import AccountApi
from ..editor import origin_allowed
from ..errors import ApiFailure
from ..metrics import Metrics
from ..static import SECURITY_HEADERS
from .answers import failure_response
from .exchange import Exchange, open_exchange
from .files import DOCS

UNKNOWN_ROUTE = "unknown"  # rótulo de métrica: caminho sem rota
STATIC_ROUTE = "static"  # rótulo de métrica: arquivo do app ou da referência da API


class Perimeter:
    """Envolve o app inteiro, por fora até do tratamento de erro 500, que também leva os cabeçalhos."""

    def __init__(
        self,
        app: ASGIApp,
        *,
        port: int,
        accounts: AccountApi | None,
        has_editor: bool,
        local_only: bool,
        metrics: Metrics | None = None,
    ) -> None:
        self._app = app
        self._port = port
        self._accounts = accounts
        self._has_editor = has_editor
        self._local_only = local_only  # só esta máquina alcança o servidor?
        self._metrics = metrics  # só com ``--porta-metricas``

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Atende um pedido: guarda, rota e cabeçalhos da resposta."""
        if scope["type"] == "lifespan":
            await self._app(scope, receive, send)
            return
        if scope["type"] != "http":
            raise RuntimeError(f"só HTTP passa pela guarda, veio {scope['type']}")
        exchange = open_exchange(scope, port=self._port, accounts=self._accounts)

        async def answer(message: Message) -> None:
            if message["type"] == "http.response.start":
                exchange.answered = True
                _complete_headers(MutableHeaders(scope=message), exchange)
                self._record(exchange, message["status"], _route_label(scope, exchange, message))
            await send(message)

        try:
            self._guard(exchange)
        except ApiFailure as exc:
            await failure_response(exc)(scope, receive, answer)
            return
        try:
            await self._app(scope, receive, answer)
        except asyncio.CancelledError:  # o servidor encerra e este pedido passou da tolerância
            if not exchange.answered:
                closing = ApiFailure(503, "busy", "o servidor está encerrando", retry_after=5)
                await failure_response(closing)(scope, receive, answer)
        except Exception:
            if (
                not exchange.crashed
            ):  # o Starlette relança o que ``answers`` já respondeu e registrou
                raise

    def _record(self, exchange: Exchange, status: int, route: str) -> None:
        """Uma linha por pedido, nunca com cabeçalho, corpo nem query string."""
        elapsed = time.perf_counter() - exchange.started
        if self._metrics is not None:
            self._metrics.observe_request(route, exchange.method, status, elapsed)
        line = access_line(
            when=datetime.now(),
            client=exchange.peer,
            method=exchange.method,
            path=exchange.path,
            status=status,
            seconds=elapsed,
            color=use_color(sys.stderr),
        )
        sys.stderr.write(line + "\n")

    def _guard(self, exchange: Exchange) -> None:
        """``/editor/*`` e ``/docs/*`` só existem para pedidos de dentro desta máquina.

        O que falha em quem nem devia saber deles é ``404``: o servidor sem editor, a conexão de fora do loopback ou
        vinda de proxy. Daí, ``403`` se o ``Host`` não é local (DNS rebinding) ou, num pedido que muda algo, se o
        ``Origin`` é outro (CSRF). Nas outras rotas o ``Host`` só precisa ser local quando o servidor escuta em
        loopback com o editor ligado; na rede, os jogadores entram pelo endereço dela.
        """
        if exchange.path == "/editor" or exchange.path.startswith("/editor/"):
            if not self._has_editor or not exchange.from_this_machine:
                raise ApiFailure(404, "not_found", f"rota desconhecida: {exchange.path}")
        elif exchange.path == DOCS or exchange.path.startswith(f"{DOCS}/"):
            if not exchange.from_this_machine:
                raise ApiFailure(404, "not_found", f"rota desconhecida: {exchange.path}")
        elif not self._has_editor or not self._local_only:
            return
        if not exchange.local_host:
            raise ApiFailure(403, "host_not_allowed", "o editor só responde em localhost")
        if exchange.method not in ("GET", "HEAD") and not origin_allowed(
            exchange.headers.get("Origin"), exchange.headers.get("Host")
        ):
            raise ApiFailure(403, "origin_not_allowed", "origem não permitida")


def _route_label(scope: Scope, exchange: Exchange, message: Message) -> str:
    """O padrão da rota, nunca o caminho real, que carrega ids."""
    if exchange.is_file:
        return STATIC_ROUTE
    route = scope.get("route")
    if route is None or message["status"] == 405:
        return UNKNOWN_ROUTE
    return str(route.path)


def _complete_headers(headers: MutableHeaders, exchange: Exchange) -> None:
    headers.setdefault("Cache-Control", "no-store")
    headers.setdefault("X-Content-Type-Options", SECURITY_HEADERS["X-Content-Type-Options"])
    if headers.get("Content-Type") == "application/json":
        headers["Content-Type"] = "application/json; charset=utf-8"
    if exchange.set_cookie is not None:
        headers["Set-Cookie"] = exchange.set_cookie
    if exchange.declares_body and not exchange.body_read:
        headers["Connection"] = "close"  # corpo que ninguém leu não pode virar outro pedido
