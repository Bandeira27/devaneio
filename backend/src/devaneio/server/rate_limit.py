"""Limite de tentativas com espera crescente, em memória.

Serve ao login, ao código de recuperação, ao cadastro e às conferências de senha de uma conta logada. Depois de
``FREE`` falhas seguidas na mesma chave o servidor recusa por um tempo que dobra a cada nova falha, até um teto. Não
trava uma conta inteira: a chave inclui a origem, senão qualquer um trancaria a conta do outro. Reinício do servidor
zera tudo (aceito: o objetivo é frear tentativa em massa, não guardar histórico).
"""

from __future__ import annotations

import math
import threading
from collections.abc import Callable, Hashable
from dataclasses import dataclass

from .errors import ApiFailure

FREE = 5  # falhas seguidas antes de a espera começar
BASE_WAIT = 30.0  # segundos da primeira espera
MAX_WAIT = 900.0  # teto da espera
FORGET_AFTER = 3600.0  # sem falha por tanto tempo, a conta de falhas recomeça
MAX_KEYS = 10_000  # teto de chaves lembradas (memória)


@dataclass
class _Entry:
    fails: int = 0
    last: float = 0.0
    blocked_until: float = 0.0


class AttemptLimiter:
    """Conta falhas por chave e recusa (``429 rate_limited``) quem insiste."""

    def __init__(self, clock: Callable[[], float]) -> None:
        self._clock = clock
        self._entries: dict[Hashable, _Entry] = {}
        self._lock = threading.Lock()

    def check(self, key: Hashable) -> None:
        """``429`` com ``retry_after`` se a chave está esperando; não conta como falha."""
        now = self._clock()
        with self._lock:
            entry = self._entries.get(key)
            if entry is not None and entry.blocked_until > now:
                raise ApiFailure(
                    429,
                    "rate_limited",
                    "tentativas demais; espere um pouco antes de tentar de novo",
                    retry_after=math.ceil(entry.blocked_until - now),
                )

    def failed(self, key: Hashable, *, free: int = FREE) -> None:
        """Registra uma falha; da ``free``-ésima em diante a chave passa a esperar."""
        now = self._clock()
        with self._lock:
            entry = self._entries.get(key)
            if entry is None or now - entry.last > FORGET_AFTER:
                entry = _Entry()
                entry.last = now  # a entrada nova não é a "mais antiga" que o corte descartaria
                self._entries[key] = entry
                self._trim(now)
            entry.fails += 1
            entry.last = now
            if entry.fails >= free:
                wait = min(BASE_WAIT * 2 ** (entry.fails - free), MAX_WAIT)
                entry.blocked_until = now + wait

    def succeeded(self, key: Hashable) -> None:
        """Esquece as falhas da chave."""
        with self._lock:
            self._entries.pop(key, None)

    def _trim(self, now: float) -> None:
        if len(self._entries) <= MAX_KEYS:
            return
        for key in [k for k, e in self._entries.items() if e.blocked_until <= now]:
            if len(self._entries) < MAX_KEYS:
                return
            del self._entries[key]
        oldest = sorted(self._entries, key=lambda k: self._entries[k].last)
        for key in oldest[: len(self._entries) - MAX_KEYS + 1]:
            del self._entries[key]
