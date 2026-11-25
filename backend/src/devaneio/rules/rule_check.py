"""Conferência das regras "quando... então..." na carga: o que elas citam existe e pode ser citado.

As fórmulas dos efeitos passam por ``iter_formulas`` (``validation.py``), o único percurso de
fórmulas; aqui ficam as referências, o ``actor`` e o sigilo. Os ciclos entre regras são de
``rule_graph.py``.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass

from devaneio.schema import (
    EVENTS_WITH_ACTOR,
    MAX_CONDITION_DEPTH,
    AtLocation,
    BeatDone,
    BeatEffect,
    ChangeDisposition,
    ChangeResource,
    CheckPassed,
    DamageEffect,
    HealEffect,
    ItemEffect,
    NpcDown,
    OnBeat,
    OnCheck,
    OnMove,
    OnResourceChanged,
    OnReveal,
    Resource,
    RevealFact,
    Rule,
    RuleResourceAtLeast,
    RuleResourceAtMost,
    SetResource,
    can_see,
    walk_conditions,
)

_TARGETED = (ChangeResource, SetResource, DamageEffect, HealEffect, ChangeDisposition, ItemEffect)


@dataclass(frozen=True)
class Known:
    """O que uma regra pode citar. ``world`` é ``None`` nas regras do sistema (sem campanha)."""

    skills: frozenset[str]
    resources: Mapping[str, Resource]
    world: World | None


@dataclass(frozen=True)
class World:
    """Os ids da campanha: locais, NPCs, marcos e fatos."""

    locations: frozenset[str]
    npcs: frozenset[str]
    beats: frozenset[str]
    facts: frozenset[str]


def rule_errors(rules: Iterable[Rule], where: str, known: Known) -> list[str]:
    """Os problemas de cada regra; ``where`` diz de onde elas são ("sistema", "campanha")."""
    errors: list[str] = []
    for rule in rules:
        errors += _one(rule, f"regra '{rule.id}' ({where})", known)
    return errors


def _one(rule: Rule, where: str, known: Known) -> list[str]:
    errors: list[str] = []
    cite = _Citations(where, known, errors)
    has_actor = rule.on.event in EVENTS_WITH_ACTOR
    trigger = rule.on
    if isinstance(trigger, OnMove):
        cite.location(trigger.to_location_id)
        cite.location(trigger.from_location_id)
    elif isinstance(trigger, OnCheck):
        cite.skill(trigger.skill_id)
    elif isinstance(trigger, OnResourceChanged) and trigger.resource is not None:
        cite.public_resource(trigger.resource, "no gatilho")
    elif isinstance(trigger, OnBeat):
        cite.beat(trigger.beat_id)
    elif isinstance(trigger, OnReveal):
        cite.fact(trigger.fact_id)

    too_deep = False
    for visit in walk_conditions(rule.when):
        cond = visit.condition
        if visit.depth > MAX_CONDITION_DEPTH and not too_deep:
            too_deep = True
            errors.append(f"{where}: condições aninhadas demais (até {MAX_CONDITION_DEPTH} níveis)")
        if isinstance(cond, AtLocation):
            cite.location(cond.location_id)
        elif isinstance(cond, CheckPassed):
            cite.skill(cond.skill_id)
            cite.location(cond.location_id)
        elif isinstance(cond, NpcDown):
            cite.npc(cond.npc_id)
        elif isinstance(cond, BeatDone):
            cite.beat(cond.beat_id)
        elif isinstance(cond, (RuleResourceAtLeast, RuleResourceAtMost)):
            cite.public_resource(cond.resource, "na condição")
            cite.npc(cond.npc_id)
            if cond.who == "actor" and not has_actor:
                errors.append(
                    f"{where}: o gatilho '{rule.on.event}' não tem quem o evento afeta (actor)"
                )

    for effect in rule.do:
        if isinstance(effect, (ChangeResource, SetResource)):
            cite.resource(effect.resource)
        elif isinstance(effect, RevealFact):
            cite.fact(effect.fact_id)
        elif isinstance(effect, BeatEffect):
            cite.beat(effect.beat_id)
        if isinstance(effect, _TARGETED):
            cite.npc(effect.npc_id)
            if effect.target == "actor" and not has_actor:
                errors.append(
                    f"{where}: o gatilho '{rule.on.event}' não tem quem o evento afeta (actor)"
                )
        if isinstance(effect, ChangeDisposition) and effect.target == "each_character":
            errors.append(
                f"{where}: personagem não tem disposição; o alvo de change_disposition é NPC"
            )
        if isinstance(effect, ItemEffect) and effect.target in ("npc", "npcs_here"):
            errors.append(
                f"{where}: NPC não tem inventário; o alvo de {effect.effect} é personagem"
            )
    return list(dict.fromkeys(errors))  # a mesma falta citada duas vezes aparece uma


@dataclass
class _Citations:
    """Confere cada id citado por uma regra e anota a falta, em português."""

    where: str
    known: Known
    errors: list[str]

    def _world(self, what: str, wanted: str | None, ids: frozenset[str] | None) -> None:
        if wanted is None:
            return
        if ids is None:
            self.errors.append(
                f"{self.where}: regra do sistema não pode citar o {what} '{wanted}', que é da campanha"
            )
        elif wanted not in ids:
            self.errors.append(f"{self.where}: {what} '{wanted}' não existe")

    def location(self, wanted: str | None) -> None:
        self._world("local", wanted, self.known.world.locations if self.known.world else None)

    def npc(self, wanted: str | None) -> None:
        self._world("npc", wanted, self.known.world.npcs if self.known.world else None)

    def beat(self, wanted: str | None) -> None:
        self._world("marco", wanted, self.known.world.beats if self.known.world else None)

    def fact(self, wanted: str | None) -> None:
        self._world("fato", wanted, self.known.world.facts if self.known.world else None)

    def skill(self, wanted: str | None) -> None:
        if wanted is not None and wanted not in self.known.skills:
            self.errors.append(f"{self.where}: habilidade '{wanted}' não existe")

    def resource(self, wanted: str) -> None:
        if wanted not in self.known.resources:
            self.errors.append(f"{self.where}: recurso '{wanted}' não existe")

    def public_resource(self, wanted: str, in_what: str) -> None:
        """Recurso no gatilho ou no "quando": os efeitos que todos veem contariam o valor."""
        resource = self.known.resources.get(wanted)
        if resource is None:
            self.errors.append(f"{self.where}: recurso '{wanted}' não existe")
        elif not can_see(resource, host=False, owner=False):
            self.errors.append(
                f"{self.where}: recurso '{wanted}' nem todos veem e não pode estar {in_what}; "
                "os efeitos o revelariam"
            )
