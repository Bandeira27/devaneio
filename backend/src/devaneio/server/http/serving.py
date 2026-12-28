"""O servidor de conexões: uvicorn com os prazos e o teto que ele não traz (rule 05, itens 14 e 20)."""

from __future__ import annotations

import asyncio
import math
import socket
import threading
import time
from typing import Any

import uvicorn
from uvicorn.protocols.http.h11_impl import H11Protocol

from ..account_api import AccountApi
from ..accounts import AccountService
from ..app import TableService
from ..direct_invites import DirectInvites
from ..editor import EditorService, is_loopback, peer_is_local
from ..errors import ApiFailure
from ..library import Library
from ..metrics import Metrics
from ..static import StaticSite
from .answers import JSON, failure_body
from .app import create_app
from .body import BodyReads
from .services import Services
from .waits import Waits

DEFAULT_MAX_CONNECTIONS = 128  # o dono muda com --max-conexoes
IDLE = 15  # segundos: cabeçalho que não chega, resposta que o cliente não lê e conexão parada
LINGER = 1  # segundos para quem foi recusado ler a resposta
MAX_LINGERING = 32  # recusados esperando ao mesmo tempo; acima disso a conexão cai na hora
GRACE = 2  # segundos para os pedidos em curso terminarem quando o servidor encerra
OVER_CAPACITY = b"HTTP/1.1 503 Service Unavailable\r\nRetry-After: 5\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"
_MALFORMED = failure_body(ApiFailure(400, "bad_request", "pedido HTTP malformado"))
MALFORMED = (
    f"HTTP/1.1 400 Bad Request\r\nContent-Type: {JSON}\r\nCache-Control: no-store\r\n"
    f"Connection: close\r\nContent-Length: {len(_MALFORMED)}\r\n\r\n"
).encode() + _MALFORMED


def guarded_protocol(
    *, max_connections: int, idle: float = IDLE, metrics: Metrics | None = None
) -> type[H11Protocol]:
    """O protocolo do uvicorn com teto de conexões (0: sem teto) e prazo para o cliente mandar e ler."""
    lingering: set[H11Protocol] = set()

    class GuardedProtocol(H11Protocol):
        _header_timer: asyncio.TimerHandle | None = None
        _write_timer: asyncio.TimerHandle | None = None
        _counted = False  # ocupa uma vaga do teto
        _refused = False  # já respondida: o que ainda chegar é descartado

        # O uvicorn também estreita BaseTransport para Transport aqui.
        def connection_made(self, transport: asyncio.Transport) -> None:  # type: ignore[override]
            if max_connections and len(self.connections) >= max_connections:
                self.transport = transport
                if metrics is not None:
                    metrics.connection_rejected()
                self._refuse(OVER_CAPACITY)
                return
            super().connection_made(transport)
            self._counted = True
            if metrics is not None:
                metrics.connection_opened()
            transport.set_write_buffer_limits(high=0)  # qualquer sobra por enviar arma o prazo
            self._watch_header()

        def data_received(self, data: bytes) -> None:
            if self._refused:
                return
            super().data_received(data)
            self._watch_header()

        def send_400_response(self, msg: str) -> None:  # noqa: ARG002 — assinatura do uvicorn
            self._refuse(MALFORMED)

        def _unsupported_upgrade_warning(self) -> None:
            """Calado: o aviso do uvicorn manda instalar um pacote que o servidor não usa."""

        def connection_lost(self, exc: Exception | None) -> None:
            self._stop_header_timer()
            self._stop_write_timer()
            lingering.discard(self)
            if metrics is not None and self._counted:
                metrics.connection_closed()
            super().connection_lost(exc)

        def pause_writing(self) -> None:
            super().pause_writing()
            self._write_timer = self.loop.call_later(idle, self.transport.abort)

        def resume_writing(self) -> None:
            self._stop_write_timer()
            super().resume_writing()

        def _refuse(self, answer: bytes) -> None:
            """Responde e encerra. Fechar com bytes por ler viraria um reset, e a resposta se perderia."""
            self._refused = True
            if self.cycle is not None:  # a rota em curso não tem mais a quem responder
                self.cycle.disconnected = True
                self.cycle.message_event.set()
            self.transport.write(answer)
            if len(lingering) >= MAX_LINGERING:
                self.transport.abort()
                return
            lingering.add(self)
            if self.transport.can_write_eof():
                self.transport.write_eof()
            self.loop.call_later(LINGER, self.transport.abort)

        def _stop_header_timer(self) -> None:
            if self._header_timer is not None:
                self._header_timer.cancel()
                self._header_timer = None

        def _stop_write_timer(self) -> None:
            if self._write_timer is not None:
                self._write_timer.cancel()
                self._write_timer = None

        def _watch_header(self) -> None:
            """Arma o prazo enquanto se espera um cabeçalho; mais bytes dele não o estendem."""
            answering = self.cycle is not None and not self.cycle.response_complete
            if self._refused or answering:
                self._stop_header_timer()
            elif self._header_timer is None:
                self._header_timer = self.loop.call_later(idle, self.transport.abort)

    return GuardedProtocol


class _Server(uvicorn.Server):
    """O servidor do uvicorn que solta as esperas antes de aguardar os pedidos em curso."""

    def __init__(self, config: uvicorn.Config, waits: Waits) -> None:
        super().__init__(config)
        self._waits = waits

    async def shutdown(self, sockets: list[socket.socket] | None = None) -> None:
        self._waits.close()
        await super().shutdown(sockets)


class WebServer:
    """O servidor com a mesma forma do ``http.server``: quem sobe e os testes o usam sem saber qual é."""

    def __init__(self, listener: socket.socket, config: uvicorn.Config, waits: Waits) -> None:
        self.server_address: tuple[Any, ...] = listener.getsockname()
        self._listener = listener
        self._server = _Server(config, waits)
        self._stop = threading.Event()
        self._stopped = threading.Event()
        self._failure: BaseException | None = None  # o que derrubou o laço

    def serve_forever(self) -> None:
        """Atende até ``shutdown`` ou ``KeyboardInterrupt``.

        O laço roda numa thread ``daemon``, e as threads dos pedidos herdam isso: uma chamada ao LLM em curso não segura
        o fim do processo. Se o laço cair, a exceção dele sai daqui.
        """
        runner = threading.Thread(target=self._run, name="http", daemon=True)
        runner.start()
        try:
            # Com prazo: no Windows uma espera sem ele não é interrompida pelo Ctrl-C.
            while not self._stop.wait(0.5):
                pass
        finally:
            self._server.should_exit = True
            runner.join(2 * GRACE)
            self._stopped.set()
        if self._failure is not None:
            raise self._failure

    def _run(self) -> None:
        try:
            self._server.run(sockets=[self._listener])
        except (Exception, SystemExit) as exc:  # noqa: BLE001 — fronteira da thread: ``serve_forever`` relança
            self._failure = exc
        finally:
            self._stop.set()

    def shutdown(self) -> None:
        """Pede o fim e espera ``serve_forever`` voltar, de outra thread."""
        self._stop.set()
        self._stopped.wait()

    def server_close(self) -> None:
        """Fecha a porta."""
        self._listener.close()


def make_server(
    host: str,
    port: int,
    service: TableService,
    static: StaticSite | None = None,
    editor: EditorService | None = None,
    *,
    accounts: AccountService | None = None,
    trust_proxy: bool = False,
    max_connections: int = 0,
    metrics: Metrics | None = None,
    body_reads: BodyReads | None = None,
    idle: float = IDLE,
) -> WebServer:
    """Cria o servidor já com a porta aberta, sem iniciá-lo.

    Sem ``static`` a API é só JSON; sem ``editor`` ou ``accounts``, as rotas deles são ``404``. ``trust_proxy``: há um
    proxy local na frente e o ``X-Forwarded-Proto`` dele vale. ``max_connections`` é o teto de conexões simultâneas (0:
    sem teto); ``metrics``, o registro que conta os pedidos.
    """
    family = socket.AF_INET6 if ":" in host else socket.AF_INET
    both = family == socket.AF_INET6 and socket.has_dualstack_ipv6()  # ``::`` também atende IPv4
    listener = socket.create_server((host, port), family=family, dualstack_ipv6=both)
    port = listener.getsockname()[1]
    services = Services(
        tables=service,
        editor=editor,
        invites=None if accounts is None else DirectInvites(service, accounts, time.time),
        library=None if accounts is None else Library(service, time.time),
        body_reads=body_reads or BodyReads(),
    )
    app = create_app(
        services,
        port=port,
        local_only=is_loopback(host) or peer_is_local(host),
        accounts=None
        if accounts is None
        else AccountApi(accounts, port=port, trust_proxy=trust_proxy),
        static=static,
        metrics=metrics,
        max_connections=max_connections,
    )
    config = uvicorn.Config(
        app,
        http=guarded_protocol(max_connections=max_connections, idle=idle, metrics=metrics),
        ws="none",
        proxy_headers=False,  # ligado, o uvicorn trocaria o par TCP pelo ``X-Forwarded-For``
        server_header=False,
        headers=[("Server", "devaneio")],
        access_log=False,
        log_config=None,
        timeout_keep_alive=math.ceil(idle),
        timeout_graceful_shutdown=GRACE,
    )
    return WebServer(listener, config, services.waits)
