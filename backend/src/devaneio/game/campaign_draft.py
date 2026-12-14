"""Gera um rascunho de campanha com o LLM: uma chamada e, se a conferência falhar, um reparo.

O modelo só propõe texto de história; o rascunho passa pela mesma conferência que o editor usa ao gravar
(``check_campaign_data``), em português, e **nada é gravado aqui**: quem chama entrega o rascunho ao mestre.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

from devaneio.llm import ChatClient, LlmError
from devaneio.llm.campaign_draft import (
    build_draft_messages,
    build_repair_messages,
    finish_draft,
    parse_draft,
)

from .authoring import check_campaign_data

TEMPERATURE = 0.7
MAX_PROBLEMS = 8  # quantos problemas voltam ao modelo e ao mestre; o resto só atrapalha


class DraftInvalidError(ValueError):
    """O modelo não entregou uma campanha válida nem depois do reparo; ``problems`` diz o que faltou."""

    def __init__(self, problems: list[str]) -> None:
        self.problems = list(problems)
        super().__init__("; ".join(self.problems))


@dataclass(frozen=True)
class Draft:
    """Um rascunho que passou na conferência: a campanha (JSON cru), se precisou de reparo e os problemas que sobraram."""

    data: dict[str, Any]
    repaired: bool
    report_errors: list[str]


def draft_campaign(client: ChatClient, idea: str, campaign_dir: Path) -> Draft:
    """O rascunho de uma ideia: ``DraftInvalidError`` se nem o reparo o deixa válido; ``LlmError`` se o servidor falha.

    ``campaign_dir`` é onde a conferência procura o sistema de regras. ``ValueError`` se a ideia é vazia.
    """
    if not idea.strip():
        raise ValueError("escreva a ideia da campanha")
    messages = build_draft_messages(idea)
    raw = client.complete(messages, json_mode=True, temperature=TEMPERATURE)
    data, problems = _read(raw, campaign_dir)
    if not problems and data is not None:
        return Draft(data, False, [])
    retry = build_repair_messages(messages, raw, problems)
    raw = client.complete(retry, json_mode=True, temperature=TEMPERATURE)
    data, problems = _read(raw, campaign_dir)
    if problems or data is None:
        raise DraftInvalidError(problems)
    return Draft(data, True, [])


def _read(raw: str, campaign_dir: Path) -> tuple[dict[str, Any] | None, list[str]]:
    """A campanha da resposta e os problemas dela (vazio se vale)."""
    try:
        data = finish_draft(parse_draft(raw))
    except LlmError as exc:
        return None, [str(exc)]
    checked = check_campaign_data(data, campaign_dir)
    problems = [
        f"{issue.path}: {issue.message}" if issue.path else issue.message
        for issue in checked.errors
    ]
    if not data["premise"]:
        problems.insert(0, "premise: falta a premissa (uma ou duas frases para o jogador)")
    if not data["title"]:
        problems.insert(0, "title: falta o título da campanha")
    return data, problems[:MAX_PROBLEMS]
