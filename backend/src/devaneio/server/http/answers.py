"""Os erros da API no formato do contrato: ``{"error": {"code", "message"}}``."""

from __future__ import annotations

import sys
import traceback

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException
from starlette.responses import Response

from ..accesslog import printable
from ..errors import ApiFailure
from ..models import ApiError, ErrorResponse
from .exchange import exchange_of

JSON = "application/json; charset=utf-8"


def failure_body(failure: ApiFailure) -> bytes:
    """O corpo JSON de uma falha prevista."""
    error = ErrorResponse(error=ApiError(code=failure.code, message=failure.message))
    return error.model_dump_json().encode("utf-8")


def failure_response(failure: ApiFailure) -> Response:
    """A resposta de uma falha prevista."""
    headers = {} if failure.retry_after is None else {"Retry-After": str(failure.retry_after)}
    return Response(
        failure_body(failure), status_code=failure.status, headers=headers, media_type=JSON
    )


async def _on_failure(_request: Request, exc: Exception) -> Response:
    assert isinstance(exc, ApiFailure)  # noqa: S101 — registrado só para este tipo
    return failure_response(exc)


async def _on_invalid(_request: Request, exc: Exception) -> Response:
    assert isinstance(exc, RequestValidationError)  # noqa: S101 — registrado só para este tipo
    problems = "; ".join(
        f"{'.'.join(str(p) for p in e['loc'][1:]) or e['loc'][0]}: {e['msg']}" for e in exc.errors()
    )
    return failure_response(ApiFailure(400, "bad_request", f"pedido inválido: {problems}"))


async def _on_http(request: Request, exc: Exception) -> Response:
    assert isinstance(exc, HTTPException)  # noqa: S101 — registrado só para este tipo
    path = request.url.path
    match exc.status_code:
        case 404:
            failure = ApiFailure(404, "not_found", f"rota desconhecida: {path}")
        case 405:
            failure = ApiFailure(
                405, "method_not_allowed", f"{request.method} não vale para {path}"
            )
        case status:
            failure = ApiFailure(status, "bad_request", "pedido inválido")
    return failure_response(failure)


async def _on_crash(request: Request, exc: Exception) -> Response:
    exchange = exchange_of(request)
    exchange.crashed = True
    sys.stderr.write(f"\nERRO interno em {exchange.method} {printable(exchange.path)}\n")
    traceback.print_exception(exc, file=sys.stderr)
    sys.stderr.write("\n")
    return failure_response(ApiFailure(500, "internal", "erro interno"))


def register(app: FastAPI) -> None:
    """Liga cada exceção à resposta dela."""
    app.add_exception_handler(ApiFailure, _on_failure)
    app.add_exception_handler(RequestValidationError, _on_invalid)
    app.add_exception_handler(HTTPException, _on_http)
    app.add_exception_handler(Exception, _on_crash)
