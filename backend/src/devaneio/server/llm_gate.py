"""Portão das chamadas de LLM da mesa: intervalo mínimo e uma chamada por vez, por tipo.

``say`` (texto livre dos jogadores) e ``copilot`` (consultas do anfitrião) custam chamadas ao LLM de quem
roda o servidor e usam o mesmo esqueleto: recusar se o intervalo não passou, recusar se já há uma em curso
recusar se o teto diário do servidor já foi gasto e contar o pedido (mesmo que o LLM depois falhe). Cada tipo tem a sua vaga, e quem chama devolve a vaga
num ``finally`` com ``storage.leave_slot``.
"""

from __future__ import annotations

import math
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass

from devaneio.llm import LlmConfig

from .errors import ApiFailure
from .storage import Storage


@dataclass(frozen=True)
class LlmSlot:
    """Um tipo de chamada ao LLM (texto livre, copiloto) e as mensagens de recusa dele."""

    kind: str
    rate_code: str
    rate_text: str  # com {seconds}
    busy_code: str
    busy_text: str


SAY = LlmSlot(
    "say",
    "say_rate_limited",
    "espere {seconds} s para pedir outro texto livre",
    "say_busy",
    "já há uma ação de texto livre em andamento",
)
TALK = LlmSlot(
    "talk",
    "talk_rate_limited",
    "espere {seconds} s para falar de novo com o NPC",
    "talk_busy",
    "já há uma conversa com o NPC em andamento",
)
COPILOT = LlmSlot(
    "copilot",
    "copilot_rate_limited",
    "espere {seconds} s para consultar o copiloto",
    "copilot_busy",
    "já há uma consulta ao copiloto em andamento",
)


BUDGET_CODE = "llm_budget_exhausted"
BUDGET_TEXT = "o mestre já atendeu o máximo de pedidos de hoje; o jogo segue pelos comandos e ele volta amanhã"


def require_llm(source: Callable[[], LlmConfig | None]) -> LlmConfig:
    """O LLM em uso agora; sem ele (nunca configurado, ou removido no meio do caminho), 409 ``llm_disabled``."""
    config = source()
    if config is None:
        raise ApiFailure(409, "llm_disabled", "esta mesa não tem LLM configurado")
    return config


def reserve(storage: Storage, table_id: str, slot: LlmSlot, key: str, cooldown: float) -> None:
    """Reserva a vaga de uma chamada ao LLM, respeitando o intervalo.

    ``ApiFailure`` 429 ou 409 se recusar (nada fica reservado); a recusa entra nas métricas como ``limited``.
    Depois de reservar, quem chama deve devolver a vaga num ``finally``.
    """
    try:
        _reserve(storage, table_id, slot, key, cooldown)
    except ApiFailure:
        if storage.metrics is not None:
            storage.metrics.observe_llm_limited(slot.kind)
        raise


@contextmanager
def measured(storage: Storage, slot: LlmSlot) -> Iterator[None]:
    """Mede a chamada ao LLM de uma vaga já reservada e a registra nas métricas.

    Conta ``error`` quando o LLM não respondeu (``llm_unavailable``) ou algo inesperado quebrou; qualquer outra
    recusa vem depois de o LLM responder e conta ``ok``.
    """
    started = time.perf_counter()
    result = "ok"
    try:
        yield
    except ApiFailure as failure:
        if failure.code == "llm_unavailable":
            result = "error"
        raise
    except BaseException:
        result = "error"
        raise
    finally:
        if storage.metrics is not None:
            storage.metrics.observe_llm(slot.kind, result, time.perf_counter() - started)


def _reserve(storage: Storage, table_id: str, slot: LlmSlot, key: str, cooldown: float) -> None:
    left = storage.slot_cooldown_left(table_id, slot.kind, key, cooldown)
    if left > 0:
        raise ApiFailure(429, slot.rate_code, slot.rate_text.format(seconds=math.ceil(left)))
    if not storage.enter_slot(table_id, slot.kind):
        raise ApiFailure(409, slot.busy_code, slot.busy_text)
    if not storage.llm_budget.try_spend():
        storage.leave_slot(table_id, slot.kind)
        raise ApiFailure(429, BUDGET_CODE, BUDGET_TEXT)
    storage.mark_slot(table_id, slot.kind, key)  # conta mesmo se o LLM falhar
