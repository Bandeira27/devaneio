"""Monta o app: as rotas, os arquivos, os erros e o perímetro em volta."""

from __future__ import annotations

import math
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from anyio.to_thread import current_default_thread_limiter
from fastapi import FastAPI
from starlette.types import ASGIApp

from ..account_api import AccountApi
from ..metrics import Metrics
from ..static import StaticSite
from . import answers
from .files import Files
from .perimeter import Perimeter
from .routes import ROUTERS
from .services import Services


def create_app(
    services: Services,
    *,
    port: int,
    local_only: bool,
    accounts: AccountApi | None = None,
    static: StaticSite | None = None,
    metrics: Metrics | None = None,
    max_connections: int = 0,
) -> ASGIApp:
    """O app ASGI do servidor na porta ``port``; ``local_only`` diz que ele só escuta em loopback."""

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        # O padrão são 40 threads, que as esperas de ``/events`` ocupariam. A folga cobre a thread que ainda
        # termina o pedido de um cliente que já saiu.
        current_default_thread_limiter().total_tokens = 2 * max_connections or math.inf
        yield

    app = FastAPI(
        lifespan=lifespan,
        redirect_slashes=False,
        openapi_url=None,  # a referência só sai da própria máquina, por ``/docs``
        telemetry={"auto_configure": False, "tracing": False, "metrics": False, "logs": False},
    )
    app.state.services = services
    answers.register(app)
    for router in ROUTERS:
        app.include_router(router)
    app.router.default = Files(static)
    return Perimeter(
        app,
        port=port,
        accounts=accounts,
        has_editor=services.editor is not None,
        local_only=local_only,
        metrics=metrics,
    )
