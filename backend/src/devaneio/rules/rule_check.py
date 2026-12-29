"""Conferência das regras "quando... então..." na carga: o que elas citam existe e pode ser citado.

As fórmulas dos efeitos passam por ``iter_formulas`` (``validation.py``), o único percurso de
fórmulas; aqui ficam as referências, o ``actor`` e o sigilo. Os ciclos entre regras são de
``rule_graph.py``.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import NamedTuple

from devaneio.schema import (
    EVENTS_WITH_ACTOR,
    MAX_CONDITION_DEPTH,
    AtLocation,
    BeatActive,
    BeatDone,
    BeatEffect,
    BeatFailed,
    ChangeDisposition,
    ChangeResource,
    CheckPassed,
    DamageEffect,
    Effect,
    FactRevealed,
    HealEffect,
    ItemEffect,
    NpcDown,
    NpcHostile,
    OnBeat,
    OnCheck,
    OnMove,
    OnResourceChanged,
    OnReveal,
    OnTalk,
    Resource,
    RevealFact,
    Rule,
    RuleAttributeAtLeast,
    RuleAttributeAtMost,
    RuleCarriesItem,
    RuleCheck,
    RuleResourceAtLeast,
    RuleResourceAtMost,
    SetResource,
    can_see,
    walk_conditions,
    walk_effects,
)

# Na língua da tela do editor ("essa pessoa" é o alvo que ela oferece).
_NO_ACTOR = (
    "este gatilho não tem 'essa pessoa' (quem o evento afeta); escolha outro alvo ou outra condição"
)
# As condições que perguntam algo de alguém, e por isso podem citar 'essa pessoa'.
_OF_SOMEONE = (
    RuleResourceAtLeast,
    RuleResourceAtMost,
    RuleCarriesItem,
    RuleAttributeAtLeast,
    RuleAttributeAtMost,
)
_TARGETED = (ChangeResource, SetResource, DamageEffect, HealEffect, ChangeDisposition, ItemEffect)


# Quem recebe o efeito, quando o alvo diz: um personagem ou um NPC (``actor`` depende do evento).
_HOLDER = {"each_character": "character", "npc": "npc", "npcs_here": "npc"}


def holder_errors(effect: Effect, where: str, holder: str) -> list[str]:
    """O que quem recebe (``character`` ou ``npc``) não pode receber: humor é do NPC, inventário é do personagem."""
    if isinstance(effect, ChangeDisposition) and holder == "character":
        return [
            f"{where}: personagem não tem humor; o alvo de “Mudar o humor de um NPC” precisa ser um NPC"
        ]
    if isinstance(effect, ItemEffect) and holder == "npc":
        return [
            f"{where}: NPC não tem inventário; o alvo de “Dar ou tirar um item” precisa ser um personagem"
        ]
    return []


@dataclass(frozen=True)
class Known:
    """O que uma regra pode citar. ``world`` é ``None`` nas regras do sistema (sem campanha)."""

    skills: frozenset[str]
    resources: Mapping[str, Resource]
    world: World | None
    difficulties: frozenset[str] = frozenset()
    attributes: frozenset[str] = frozenset()


@dataclass(frozen=True)
class World:
    """Os ids da campanha: locais, NPCs, marcos e fatos."""

    locations: frozenset[str]
    npcs: frozenset[str]
    beats: frozenset[str]
    facts: frozenset[str]
    # Por NPC, os tópicos de conversa (id -> tem teste); NPC que não conversa não aparece.
    topics: Mapping[str, Mapping[str, bool]]
    # Os nomes que o autor deu (NPCs e assuntos), para os avisos falarem a língua do editor;
    # falta o nome, vale o id. Assuntos: "npc/assunto".
    names: Mapping[str, str] = field(default_factory=dict)

    def name_of(self, key: str) -> str:
        """O nome que o autor deu a ``key`` (id do NPC ou "npc/assunto"), ou o próprio id."""
        return self.names.get(key, key.rpartition("/")[2])


class RuleIssue(NamedTuple):
    """Um problema de uma regra.

    ``rule_id`` é a regra; ``effect`` o caminho do efeito nela (``do.1.on_fail.0``), ou ``None`` se é do gatilho, da
    condição ou da regra toda.
    """

    rule_id: str
    effect: str | None
    message: str


def rule_errors(rules: Iterable[Rule], where: str, known: Known) -> list[str]:
    """Os problemas de cada regra; ``where`` diz de onde elas são ("sistema", "campanha")."""
    return [issue.message for issue in rule_issues(rules, where, known)]


def rule_issues(rules: Iterable[Rule], where: str, known: Known) -> list[RuleIssue]:
    """Os mesmos problemas de ``rule_errors``, cada um com a regra e o efeito a que pertence."""
    issues: list[RuleIssue] = []
    for rule in rules:
        issues += [
            RuleIssue(rule.id, effect, message)
            for effect, message in _one(rule, f"regra '{rule.id}' ({where})", known)
        ]
    return issues


def _one(rule: Rule, where: str, known: Known) -> list[tuple[str | None, str]]:
    errors: list[str] = []
    effect_of: dict[int, str] = {}  # posição do erro na lista -> efeito que o causou
    cite = Citations(where, known, errors)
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
    elif isinstance(trigger, OnTalk):
        cite.talk(trigger)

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
        elif isinstance(cond, (NpcDown, NpcHostile)):
            cite.npc(cond.npc_id)
        elif isinstance(cond, (BeatActive, BeatDone, BeatFailed)):
            cite.beat(cond.beat_id)
        elif isinstance(cond, FactRevealed):
            cite.fact(cond.fact_id)
        elif isinstance(cond, (RuleAttributeAtLeast, RuleAttributeAtMost)):
            cite.attribute(cond.attribute)
        elif isinstance(cond, (RuleResourceAtLeast, RuleResourceAtMost)):
            cite.public_resource(cond.resource, "na condição")
            cite.npc(cond.npc_id)
        if isinstance(cond, _OF_SOMEONE) and cond.who == "actor" and not has_actor:
            errors.append(f"{where}: {_NO_ACTOR}")

    if rule.otherwise and not rule.when:
        errors.append(
            f"{where}: sem condições, a regra sempre vale e o “senão” nunca vai valer; "
            "ponha uma condição ou apague o “senão”"
        )
    for path, _, tester, effect in walk_effects(rule):
        first = len(errors)
        if isinstance(effect, RuleCheck):
            cite.skill(effect.skill)
            cite.difficulty(effect.difficulty)
            if effect.target == "actor" and not has_actor:
                errors.append(f"{where}: {_NO_ACTOR}")
        elif isinstance(effect, (ChangeResource, SetResource)):
            cite.resource(effect.resource)
        elif isinstance(effect, RevealFact):
            cite.fact(effect.fact_id)
        elif isinstance(effect, BeatEffect):
            cite.beat(effect.beat_id)
        if isinstance(effect, _TARGETED):
            cite.npc(effect.npc_id)
            if effect.target == "actor" and not (has_actor or tester):
                errors.append(f"{where}: {_NO_ACTOR}")
            # Num teste de cada personagem, quem testou é sempre um personagem.
            always = effect.target == "actor" and tester == "each_character"
            holder = "character" if always else _HOLDER.get(effect.target)
            if holder is not None:
                errors += holder_errors(effect, where, holder)
        effect_of.update((position, path) for position in range(first, len(errors)))
    # a mesma falta citada duas vezes aparece uma
    return [
        (effect_of.get(position), message)
        for position, message in enumerate(errors)
        if errors.index(message) == position
    ]


@dataclass
class Citations:
    """Confere cada id citado por uma regra (ou ação própria, em ``owner``) e anota a falta, em português."""

    where: str
    known: Known
    errors: list[str]
    owner: str = "regra"

    def _world(self, what: str, wanted: str | None, ids: frozenset[str] | None) -> None:
        if wanted is None:
            return
        if ids is None:
            self.errors.append(
                f"{self.where}: {self.owner} do sistema não pode citar o {what} '{wanted}', que é da campanha"
            )
        elif wanted not in ids:
            self.errors.append(f"{self.where}: {what} '{wanted}' não existe")

    def location(self, wanted: str | None) -> None:
        """O local existe na campanha."""
        self._world("local", wanted, self.known.world.locations if self.known.world else None)

    def npc(self, wanted: str | None) -> None:
        """O NPC existe na campanha."""
        self._world("npc", wanted, self.known.world.npcs if self.known.world else None)

    def beat(self, wanted: str | None) -> None:
        """O marco existe na campanha."""
        self._world("marco", wanted, self.known.world.beats if self.known.world else None)

    def fact(self, wanted: str | None) -> None:
        """O fato existe na campanha."""
        self._world("fato", wanted, self.known.world.facts if self.known.world else None)

    def talk(self, trigger: OnTalk) -> None:
        """O gatilho de conversa: o NPC e o assunto existem, e o resultado só vale num assunto com teste."""
        if trigger.topic_id is not None and trigger.npc_id is None:
            self.errors.append(f"{self.where}: para filtrar por assunto, escolha antes o NPC")
            return
        self.npc(trigger.npc_id)
        world = self.known.world
        if trigger.passed is not None and trigger.topic_id is None:
            self.errors.append(
                f"{self.where}: o resultado do teste (passou ou falhou) só vale com um assunto "
                "escolhido, e que tenha teste"
            )
        if world is None or trigger.npc_id is None or trigger.npc_id not in world.npcs:
            return
        if trigger.topic_id is None:
            return
        topics = world.topics.get(trigger.npc_id, {})
        npc = world.name_of(trigger.npc_id)
        if trigger.topic_id not in topics:
            self.errors.append(f"{self.where}: o assunto '{trigger.topic_id}' não existe em {npc}")
        elif trigger.passed is not None and not topics[trigger.topic_id]:
            topic = world.name_of(f"{trigger.npc_id}/{trigger.topic_id}")
            self.errors.append(
                f"{self.where}: o assunto “{topic}” de {npc} não tem teste; "
                "o resultado (passou ou falhou) não vale"
            )

    def skill(self, wanted: str | None) -> None:
        """A habilidade existe no sistema."""
        if wanted is not None and wanted not in self.known.skills:
            self.errors.append(f"{self.where}: habilidade '{wanted}' não existe")

    def difficulty(self, wanted: str) -> None:
        """A dificuldade existe no sistema."""
        if wanted not in self.known.difficulties:
            self.errors.append(f"{self.where}: dificuldade '{wanted}' não existe")

    def attribute(self, wanted: str) -> None:
        """O atributo existe no sistema."""
        if wanted not in self.known.attributes:
            self.errors.append(f"{self.where}: atributo '{wanted}' não existe")

    def resource(self, wanted: str) -> None:
        """O recurso existe (do sistema ou da campanha)."""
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
