"""As esperas de long-poll: cada uma termina quando há novidade, o prazo acaba, o cliente sai ou o servidor encerra."""

from __future__ import annotations

import asyncio
import threading
from collections.abc import Callable

from fastapi import Request
from starlette.concurrency import run_in_threadpool


class Waits:
    """Roda leituras que esperam numa thread e as solta antes da hora se ninguém mais quer a resposta.

    Sem isto a thread de um cliente que saiu ficaria presa até o fim do ``wait``, já sem contar no teto de conexões.
    """

    def __init__(self) -> None:
        self._closing = asyncio.Event()

    def close(self) -> None:
        """Solta todas as esperas: o servidor vai encerrar. Chamado no laço de eventos."""
        self._closing.set()

    async def run[T](
        self, request: Request, read: Callable[[Callable[[], bool]], T], wake: Callable[[], None]
    ) -> T:
        """O resultado de ``read``, que recebe a pergunta "desisto?" e a refaz sempre que ``wake`` a acorda."""
        given_up = threading.Event()

        async def give_up_after(reason: asyncio.Task[None]) -> None:
            await reason
            given_up.set()
            await run_in_threadpool(wake)

        reasons = [
            asyncio.create_task(_client_left(request)),
            asyncio.create_task(self._closed()),
        ]
        watchers = [asyncio.create_task(give_up_after(reason)) for reason in reasons]
        try:
            return await run_in_threadpool(read, given_up.is_set)
        finally:
            for task in (*watchers, *reasons):
                task.cancel()

    async def _closed(self) -> None:
        await self._closing.wait()


async def _client_left(request: Request) -> None:
    while (await request.receive())["type"] != "http.disconnect":
        pass
