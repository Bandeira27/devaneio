"""Os arquivos: o app (``--web``) e a página de referência da API, para o que nenhuma rota reconhece (rule 05, item 23)."""

from __future__ import annotations

from pathlib import Path

from starlette.concurrency import run_in_threadpool
from starlette.requests import HTTPConnection
from starlette.responses import Response
from starlette.types import Receive, Scope, Send

from ..errors import ApiFailure
from ..static import MAX_STATIC_BYTES, SECURITY_HEADERS, StaticFile, StaticSite
from .answers import JSON
from .exchange import Exchange, exchange_of
from .openapi import document_bytes

APIDOCS_DIR = Path(__file__).parent.parent / "apidocs"  # a página (Scalar) da referência
DOCS = "/docs"


class Files:
    """O destino do roteador quando nenhuma rota casa: um arquivo ou ``404``. A API vem sempre antes."""

    def __init__(self, site: StaticSite | None) -> None:
        self._site = site  # sem ``--web`` a API é só JSON
        self._apidocs = StaticSite(APIDOCS_DIR)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Responde o arquivo do caminho, só a ``GET`` e ``HEAD``."""
        exchange = exchange_of(HTTPConnection(scope))
        response = await run_in_threadpool(
            self._answer, exchange, scope["raw_path"].decode("ascii")
        )
        exchange.is_file = True
        await response(scope, receive, send)

    def _answer(self, exchange: Exchange, raw: str) -> Response:
        head_only = exchange.method == "HEAD"
        if head_only or exchange.method == "GET":
            if raw == f"{DOCS}/openapi.json":
                return Response(document_bytes(), media_type=JSON)
            found = self._lookup(raw)
            if found is not None:
                return _file_response(found, exchange, head_only=head_only)
        raise _missing(exchange)

    def _lookup(self, raw: str) -> StaticFile | None:
        # A guarda do perímetro já limitou ``/docs`` à própria máquina.
        if raw == DOCS or raw.startswith(f"{DOCS}/"):
            found = self._apidocs.lookup(raw[len(DOCS) :] or "/")
            if found is not None:
                return found
        # ``//x`` vale ``/x`` só aqui: antes, ``//docs`` escaparia da guarda, que olha o caminho como veio.
        return None if self._site is None else self._site.lookup(f"/{raw.lstrip('/')}")


def _file_response(found: StaticFile, exchange: Exchange, *, head_only: bool) -> Response:
    headers = {"Cache-Control": found.cache_control, **SECURITY_HEADERS}
    body = b""
    if head_only:  # basta o tamanho que o ``lookup`` já mediu
        headers["Content-Length"] = str(found.size)
    else:
        try:
            with found.path.open("rb") as handle:
                body = handle.read(MAX_STATIC_BYTES + 1)  # o teto vale para o que foi lido
        except OSError:  # sumiu entre o ``lookup`` e a leitura
            raise _missing(exchange) from None
        if len(body) > MAX_STATIC_BYTES:
            raise _missing(exchange)
    return Response(body, headers=headers, media_type=found.content_type)


def _missing(exchange: Exchange) -> ApiFailure:
    return ApiFailure(404, "not_found", f"rota desconhecida: {exchange.path}")
