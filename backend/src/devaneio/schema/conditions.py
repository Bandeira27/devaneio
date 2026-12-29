"""Percorrer as condições: onde estão as listas da campanha e cada condição dentro delas (as de regra também).

Um só percurso para quem confere referências (``campaign_validation``), recursos (a conferência
contra o sistema) e avisos de autoria: ``any``, ``all`` e ``not`` aninham, e uma conferência que
olhasse só a lista de cima deixaria passar uma referência errada lá dentro.
"""

from __future__ import annotations

from collections.abc import Iterable, Iterator
from dataclasses import dataclass

from .campaign import AllOf, AnyOf, Campaign, Condition, Not
from .rule import RuleAllOf, RuleAnyOf, RuleCondition, RuleNot


@dataclass(frozen=True)
class ConditionList:
    """Uma lista de condições da campanha: onde está e, se for de um marco, de um fato ou da conversa de um NPC, qual."""

    where: str  # "marco 'x', activate_when"
    conditions: list[Condition]
    beat_id: str | None = None
    label: str = ""  # a mesma lista na língua do editor, para os avisos ao autor
    fact_id: str | None = None
    npc_id: str | None = None


@dataclass(frozen=True)
class Visit:
    """Uma condição encontrada no percurso.

    ``depth`` conta a partir de 1 (a lista de cima). ``negated`` diz se ela está dentro de um
    ``not`` (em qualquer nível acima). ``required`` diz se ela precisa valer para a lista valer:
    está na lista de cima ou só dentro de ``all``, sem ``any`` nem ``not`` no caminho.
    """

    condition: Condition | RuleCondition
    depth: int
    negated: bool
    required: bool


def condition_lists(campaign: Campaign) -> list[ConditionList]:
    """Todas as listas de condições da campanha, na ordem do arquivo."""
    lists = [
        ConditionList(
            f"marco '{beat.id}', {name}",
            getattr(beat, name),
            beat.id,
            f"marco '{beat.id}' (condição para {verb})",
        )
        for beat in campaign.beats
        for name, verb in (("activate_when", "ativar"), ("complete_when", "concluir"))
    ]
    lists += [
        ConditionList(
            f"fato '{fact.id}', reveal_when",
            fact.reveal_when,
            None,
            f"fato '{fact.id}' (condição para revelar)",
            fact.id,
        )
        for fact in campaign.facts
    ]
    lists += [
        ConditionList(
            f"npc '{npc.id}', tópico '{topic.id}', when",
            topic.when,
            None,
            f"npc '{npc.id}', assunto “{topic.label}” (condição para aparecer)",
            npc_id=npc.id,
        )
        for npc in campaign.npcs
        if npc.talk is not None
        for topic in npc.talk.topics
    ]
    return lists


def walk_conditions(conditions: Iterable[Condition | RuleCondition]) -> Iterator[Visit]:
    """Cada condição da lista e de dentro dos combinadores, de cima para baixo."""
    for condition in conditions:
        yield from _walk(condition, depth=1, negated=False, required=True)


# Os combinadores dos dois mundos: marcos e fatos (``Condition``) e regras (``RuleCondition``).
_ALL = (AllOf, RuleAllOf)
_ANY = (AnyOf, RuleAnyOf)
_NOT = (Not, RuleNot)


def _walk(
    condition: Condition | RuleCondition, *, depth: int, negated: bool, required: bool
) -> Iterator[Visit]:
    yield Visit(condition, depth, negated, required)
    if isinstance(condition, _ALL):
        for inner in condition.of:
            yield from _walk(inner, depth=depth + 1, negated=negated, required=required)
    elif isinstance(condition, _ANY):
        for inner in condition.of:
            yield from _walk(inner, depth=depth + 1, negated=negated, required=False)
    elif isinstance(condition, _NOT):
        yield from _walk(condition.condition, depth=depth + 1, negated=True, required=False)
