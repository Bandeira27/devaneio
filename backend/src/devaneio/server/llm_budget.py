"""O teto diário de pedidos ao LLM, no servidor inteiro."""

from __future__ import annotations

import threading
import time
from collections.abc import Callable


class LlmBudget:
    """Conta os pedidos ao mestre do dia (texto livre, conversa com NPC e copiloto, todos juntos).

    ``limit`` 0 é sem teto. O dia é o da data local do servidor e o contador mora na memória: reiniciar o servidor o
    zera. Quem gasta é a mesma chave do LLM do dono do servidor, então o teto é dele, não do anfitrião de uma mesa.
    """

    def __init__(self, limit: int, clock: Callable[[], float] = time.time) -> None:
        if limit < 0:
            raise ValueError("o teto diário do LLM não pode ser negativo")
        self._limit = limit
        self._clock = clock
        self._lock = threading.Lock()
        self._day = ""
        self._spent = 0

    @property
    def limit(self) -> int:
        """O teto de pedidos por dia (0: sem teto)."""
        return self._limit

    def remaining(self) -> int | None:
        """Quantos pedidos ainda cabem hoje, ou ``None`` sem teto."""
        if self._limit == 0:
            return None
        today = time.strftime("%Y-%m-%d", time.localtime(self._clock()))
        with self._lock:
            return self._limit - (self._spent if today == self._day else 0)

    def try_spend(self) -> bool:
        """Gasta um pedido do dia; ``False`` (sem gastar) se o teto de hoje já foi atingido."""
        if self._limit == 0:
            return True
        today = time.strftime("%Y-%m-%d", time.localtime(self._clock()))
        with self._lock:
            if today != self._day:
                self._day, self._spent = today, 0
            if self._spent >= self._limit:
                return False
            self._spent += 1
            return True
