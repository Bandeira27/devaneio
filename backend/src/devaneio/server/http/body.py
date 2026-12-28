"""A leitura do corpo antes da rota: quem pode mandar, quanto, em quanto tempo e quantos ao mesmo tempo.

O FastAPI lê o corpo antes de resolver as dependências. ``guarded_route`` entra um passo antes, no ponto de extensão
que ele oferece (``route_class``), para recusar sem ler e para validar fora do laço de eventos; o OpenAPI continua sendo o dele.
"""

from __future__ import annotations

import asyncio
from collections import Counter
from collections.abc import Callable, Coroutine, Iterator
from contextlib import contextmanager
from typing import Any, ClassVar, Literal

from fastapi import Request, Response
from fastapi.routing import APIRoute
from pydantic import BaseModel, ValidationError
from starlette.concurrency import run_in_threadpool

from ..errors import ApiFailure
from .exchange import Exchange, exchange_of

MAX_BODY = 64 * 1024
MAX_PROBLEMS = 10  # erros de validação listados numa resposta

type Access = Literal["public", "bearer", "host", "local", "account"]
"""Quem chama: ``public`` sem token; ``bearer`` jogador ou anfitrião; ``host`` só o anfitrião; ``local`` só a própria máquina; ``account`` quem tem sessão de conta (cookie)."""


class BodyReads:
    """Os corpos sendo lidos agora, por origem. Só o laço de eventos o usa, então dispensa trava."""

    def __init__(self, *, per_origin: int = 16, deadline: float = 20.0) -> None:
        self.per_origin = per_origin
        self.deadline = deadline  # segundos para o corpo inteiro chegar
        self._reading: Counter[str] = Counter()

    @contextmanager
    def slot(self, origin: str) -> Iterator[None]:
        """Reserva uma leitura; ``429`` se a origem já tem o máximo em curso."""
        if self._reading[origin] >= self.per_origin:
            raise ApiFailure(429, "busy", "pedidos demais ao mesmo tempo", retry_after=5)
        self._reading[origin] += 1
        try:
            yield
        finally:
            self._reading[origin] -= 1
            if not self._reading[origin]:
                del self._reading[origin]


class GuardedRoute(APIRoute):
    """Uma rota da API; ``access`` diz à referência quem pode chamá-la."""

    access: ClassVar[Access]


def guarded_route(
    *,
    access: Access,
    before: Callable[[Exchange], None] | None = None,
    limit: int = MAX_BODY,
) -> type[GuardedRoute]:
    """Uma classe de rota que roda ``before`` e só então lê o corpo, até ``limit`` bytes.

    ``before`` roda numa thread, porque pode ler o banco, e recusa levantando ``ApiFailure``.
    """

    class Route(GuardedRoute):
        def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
            handle = super().get_route_handler()
            model = _body_model(self)

            async def guarded(request: Request) -> Response:
                exchange = exchange_of(request)
                if before is not None:
                    await run_in_threadpool(before, exchange)
                if model is not None:
                    request = await _with_body(request, exchange, model, limit)
                return await handle(request)

            return guarded

    Route.access = access
    return Route


def _body_model(route: APIRoute) -> type[BaseModel] | None:
    """O modelo do corpo da rota, ou ``None`` se ela não tem corpo."""
    if route.body_field is None:
        return None
    model = route.body_field.field_info.annotation
    if not (isinstance(model, type) and issubclass(model, BaseModel)):
        raise TypeError(f"o corpo de {route.path} precisa ser um modelo Pydantic")
    return model


async def _with_body(
    request: Request, exchange: Exchange, model: type[BaseModel], limit: int
) -> Request:
    length = _declared_length(exchange, limit)
    reads: BodyReads = request.app.state.services.body_reads
    with reads.slot(exchange.origin):
        try:
            async with asyncio.timeout(reads.deadline):
                body = await _receive(request)
        except TimeoutError:
            raise ApiFailure(408, "request_timeout", "corpo incompleto") from None
    if len(body) != length:
        raise ApiFailure(408, "request_timeout", "corpo incompleto")
    exchange.body_read = True
    # Numa thread: um corpo grande e cheio de erros pararia o laço de eventos, e com ele todos os outros pedidos.
    return _ReadRequest(request, body, await run_in_threadpool(_parse, model, body))


def _parse(model: type[BaseModel], body: bytes) -> BaseModel:
    try:
        return model.model_validate_json(body)
    except ValidationError as exc:
        found = exc.errors(include_url=False, include_context=False, include_input=False)
    problems = "; ".join(
        f"{'.'.join(str(p) for p in e['loc']) or 'corpo'}: {e['msg']}" for e in found[:MAX_PROBLEMS]
    )
    more = f"; e mais {len(found) - MAX_PROBLEMS}" if len(found) > MAX_PROBLEMS else ""
    raise ApiFailure(400, "bad_request", f"corpo inválido: {problems}{more}")


class _ReadRequest(Request):
    """O pedido com o corpo já lido e validado: o FastAPI recebe o modelo pronto e só o repassa à rota."""

    def __init__(self, request: Request, body: bytes, parsed: BaseModel) -> None:
        super().__init__(request.scope, request.receive)
        self._read = body
        self._parsed = parsed

    async def body(self) -> bytes:
        return self._read

    async def json(self) -> Any:
        return self._parsed


async def _receive(request: Request) -> bytes:
    """O corpo até o fim, ou o que chegou até o cliente sumir; o servidor não entrega além do anunciado."""
    received = bytearray()
    more = True
    while more:
        message = await request.receive()
        received += message.get("body", b"")
        more = message.get("more_body", False)
    return bytes(received)


def _declared_length(exchange: Exchange, limit: int) -> int:
    headers = exchange.headers
    if "Transfer-Encoding" in headers:
        raise ApiFailure(400, "bad_request", "Transfer-Encoding não é aceito; envie Content-Length")
    lengths = headers.get_all("Content-Length") or []
    if len(lengths) > 1:
        raise ApiFailure(400, "bad_request", "Content-Length repetido")
    raw = lengths[0] if lengths else ""
    if not (raw.isascii() and raw.isdigit()):
        raise ApiFailure(411, "length_required", "Content-Length ausente ou inválido")
    if int(raw) > limit:
        raise ApiFailure(413, "payload_too_large", f"corpo acima de {limit} bytes")
    content_type = headers.get("Content-Type", "").split(";")[0].strip().lower()
    if content_type != "application/json":
        raise ApiFailure(415, "unsupported_media_type", "Content-Type precisa ser application/json")
    return int(raw)
