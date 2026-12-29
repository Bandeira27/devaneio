"""Regras "quando... então..." do autor: gatilho, condições e efeitos, tudo dado.

Uma regra escuta um tipo de evento do log (``on``), confere condições (``when``) e aplica efeitos
(``do``) em ordem. Nada aqui executa: o interpretador é ``engine/rule_runner.py``. As fórmulas
dos efeitos são texto, conferido na carga (``rules/validation.py``), como decide o desenho.
"""

from collections.abc import Iterator
from typing import Annotated, Literal, NamedTuple

from pydantic import Field, model_validator

from .common import AttrId, Id, ItemName, StrictModel
from .condition_types import (
    AtLocation,
    AttributeBound,
    BeatActive,
    BeatDone,
    BeatFailed,
    CheckPassed,
    FactRevealed,
    NpcDown,
    NpcHostile,
    ResourceBound,
    TurnAtLeast,
)

# --- gatilho: o tipo de evento e filtros simples, fechados por tipo ----------------------


class OnMove(StrictModel):
    """O grupo foi de um local a outro."""

    event: Literal["move"]
    to_location_id: Id | None = None
    from_location_id: Id | None = None


class OnCheck(StrictModel):
    """Alguém fez um teste. ``passed`` filtra por sucesso (``True``) ou falha (``False``)."""

    event: Literal["check"]
    skill_id: Id | None = None
    passed: bool | None = None


class OnDamage(StrictModel):
    """Alguém sofreu dano."""

    event: Literal["damage"]


class OnHeal(StrictModel):
    """Alguém foi curado."""

    event: Literal["heal"]


class OnResourceChanged(StrictModel):
    """Um recurso de alguém mudou. ``direction`` filtra por subida ou descida."""

    event: Literal["resource_changed"]
    resource: AttrId | None = None
    direction: Literal["up", "down"] | None = None


class OnTurnEnd(StrictModel):
    """Um turno terminou."""

    event: Literal["turn_end"]


class OnBeat(StrictModel):
    """Um marco foi ativado, concluído ou falhou."""

    event: Literal["beat_activated", "beat_done", "beat_failed"]
    beat_id: Id | None = None


class OnReveal(StrictModel):
    """Um fato foi revelado."""

    event: Literal["reveal"]
    fact_id: Id | None = None


class OnTalk(StrictModel):
    """Alguém conversou com um NPC. ``topic_id`` pede ``npc_id``; ``passed`` filtra o teste do tópico."""

    event: Literal["talk"]
    npc_id: Id | None = None
    topic_id: Id | None = None
    passed: bool | None = None


class OnItem(StrictModel):
    """Um personagem ganhou ou perdeu um item."""

    event: Literal["item_gained", "item_lost"]
    item: ItemName | None = None


Trigger = Annotated[
    OnMove
    | OnCheck
    | OnDamage
    | OnHeal
    | OnResourceChanged
    | OnTurnEnd
    | OnBeat
    | OnReveal
    | OnItem
    | OnTalk,
    Field(discriminator="event"),
]

# Os eventos que têm "actor": quem o evento afeta (quem testou, quem recebeu dano ou cura, quem
# carrega o recurso, quem ganhou ou perdeu o item, quem falou com o NPC). Os outros não têm, e regra
# sobre eles não cita actor.
EVENTS_WITH_ACTOR = frozenset(
    {"check", "damage", "heal", "resource_changed", "item_gained", "item_lost", "talk"}
)

# --- condições de regra: as de marco e fato, mais "actor" ---------------------------------

# De quem é o recurso que a condição de regra olha: os de marco e fato, mais quem o evento afeta.
RuleResourceHolder = Literal["any_character", "every_character", "npc", "actor"]


class RuleResourceAtLeast(ResourceBound):
    """Como ``resource_at_least``, podendo olhar o ``actor`` do evento."""

    kind: Literal["resource_at_least"]
    who: RuleResourceHolder


class RuleResourceAtMost(ResourceBound):
    """Como ``resource_at_most``, podendo olhar o ``actor`` do evento."""

    kind: Literal["resource_at_most"]
    who: RuleResourceHolder


# De quem é o item ou o atributo que a condição de regra olha. Se quem o evento afeta é um NPC, ela não vale.
RuleCharacterHolder = Literal["any_character", "every_character", "actor"]


class RuleCarriesItem(StrictModel):
    """Como ``carries_item``, podendo olhar o ``actor`` do evento."""

    kind: Literal["carries_item"]
    who: RuleCharacterHolder
    item: ItemName


class RuleAttributeAtLeast(AttributeBound):
    """Como ``attribute_at_least``, podendo olhar o ``actor`` do evento."""

    kind: Literal["attribute_at_least"]
    who: RuleCharacterHolder


class RuleAttributeAtMost(AttributeBound):
    """Como ``attribute_at_most``, podendo olhar o ``actor`` do evento."""

    kind: Literal["attribute_at_most"]
    who: RuleCharacterHolder


class RuleAnyOf(StrictModel):
    """Vale quando ao menos uma das condições de regra vale."""

    kind: Literal["any"]
    of: list["RuleCondition"] = Field(min_length=1)


class RuleAllOf(StrictModel):
    """Vale quando todas as condições de regra valem."""

    kind: Literal["all"]
    of: list["RuleCondition"] = Field(min_length=1)


class RuleNot(StrictModel):
    """Vale quando a condição de regra não vale."""

    kind: Literal["not"]
    condition: "RuleCondition"


RuleCondition = Annotated[
    AtLocation
    | NpcDown
    | NpcHostile
    | BeatActive
    | BeatDone
    | BeatFailed
    | FactRevealed
    | TurnAtLeast
    | CheckPassed
    | RuleCarriesItem
    | RuleAttributeAtLeast
    | RuleAttributeAtMost
    | RuleResourceAtLeast
    | RuleResourceAtMost
    | RuleAnyOf
    | RuleAllOf
    | RuleNot,
    Field(discriminator="kind"),
]
for _combinator in (RuleAnyOf, RuleAllOf, RuleNot):
    _combinator.model_rebuild()

# --- efeitos: primitivas do motor com argumentos, nunca código ---------------------------

# Em quem o efeito age: quem o evento afeta, cada personagem, um NPC pelo id, os NPCs do local e, só nas ações
# próprias, o alvo que quem usa escolheu (``param``).
Target = Literal["actor", "each_character", "npc", "npcs_here", "param"]


class _Targeted(StrictModel):
    """O alvo de um efeito; ``npc_id`` só com ``target = npc``."""

    target: Target
    npc_id: Id | None = None

    @model_validator(mode="after")
    def _npc_only_with_npc(self) -> "_Targeted":
        if (self.target == "npc") != (self.npc_id is not None):
            raise ValueError("npc_id vai junto com target = npc, e só com ele")
        return self


class ChangeResource(_Targeted):
    """Soma ``by`` (fórmula, com os números de cada alvo) ao recurso, parando no limite."""

    effect: Literal["change_resource"]
    resource: AttrId
    by: str = Field(min_length=1)


class SetResource(_Targeted):
    """Põe o recurso em ``to`` (fórmula), preso aos limites dele."""

    effect: Literal["set_resource"]
    resource: AttrId
    to: str = Field(min_length=1)


class DamageEffect(_Targeted):
    """Dano de ``amount`` (fórmula; zero ou menos não fere)."""

    effect: Literal["damage"]
    amount: str = Field(min_length=1)
    source: str = Field(default="regra", min_length=1, max_length=40)


class HealEffect(_Targeted):
    """Cura de ``amount`` (fórmula; zero ou menos não cura)."""

    effect: Literal["heal"]
    amount: str = Field(min_length=1)
    source: str = Field(default="regra", min_length=1, max_length=40)


class ChangeDisposition(_Targeted):
    """Soma ``by`` (fórmula) à disposição dos NPCs alvo (personagens não têm disposição)."""

    effect: Literal["change_disposition"]
    by: str = Field(min_length=1)


class ItemEffect(_Targeted):
    """Dá ou tira um item dos personagens alvo (NPC não tem inventário)."""

    effect: Literal["give_item", "take_item"]
    item: ItemName


class RevealFact(StrictModel):
    """Revela um fato (o motor continua sendo quem revela)."""

    effect: Literal["reveal_fact"]
    fact_id: Id


class BeatEffect(StrictModel):
    """Ativa, conclui ou faz falhar um marco."""

    effect: Literal["activate_beat", "complete_beat", "fail_beat"]
    beat_id: Id


Effect = Annotated[
    ChangeResource
    | SetResource
    | DamageEffect
    | HealEffect
    | ChangeDisposition
    | ItemEffect
    | RevealFact
    | BeatEffect,
    Field(discriminator="effect"),
]


class RuleCheck(StrictModel):
    """Um teste de habilidade pedido pela regra: ``on_pass`` roda para quem passa, ``on_fail`` para quem falha.

    ``target`` diz quem testa: quem o evento afeta ou cada personagem, um de cada vez, cada um com o próprio resultado.
    Dentro dos ramos, ``actor`` é quem testou; não cabe outro teste.
    """

    effect: Literal["check"]
    target: Literal["actor", "each_character"]
    skill: Id
    difficulty: Id
    on_pass: list[Effect] = []
    on_fail: list[Effect] = []


# O que cabe no "então" de uma regra: um efeito ou um teste com os dois ramos.
RuleStep = Annotated[
    ChangeResource
    | SetResource
    | DamageEffect
    | HealEffect
    | ChangeDisposition
    | ItemEffect
    | RevealFact
    | BeatEffect
    | RuleCheck,
    Field(discriminator="effect"),
]


def effect_formula(effect: Effect) -> str | None:
    """A fórmula de um efeito (``by``, ``to`` ou ``amount``), ou ``None`` se ele não tem.

    O único lugar que sabe qual campo de cada efeito é fórmula: a carga confere por aqui
    (``iter_formulas``) e o motor avalia por aqui, então efeito novo com fórmula entra só neste lugar.
    """
    if isinstance(effect, (ChangeResource, ChangeDisposition)):
        return effect.by
    if isinstance(effect, SetResource):
        return effect.to
    if isinstance(effect, (DamageEffect, HealEffect)):
        return effect.amount
    return None


class CycleAck(StrictModel):
    """A confirmação do autor de que um ciclo de regras termina, e por quê.

    Vale só para aquele ciclo (os ids das regras dele, em qualquer ordem): se as regras mudarem e o
    ciclo for outro, a confirmação volta a ser pedida. O motor a ignora.
    """

    cycle: list[Id] = Field(min_length=1)
    reason: str = Field(min_length=1)


# Tetos de máquina, não de jogo (a cascata é segurada pela trava do motor e pelos ciclos na carga):
# efeitos por regra e regras por arquivo, para um arquivo grande não pesar a cada comando e carga.
MAX_EFFECTS = 16
MAX_RULES = 200


class Rule(StrictModel):
    """Uma regra: quando ``on`` acontece e todas as de ``when`` valem, aplica ``do`` em ordem.

    ``otherwise`` é o "senão": roda no lugar de ``do`` quando ``on`` acontece e ``when`` não vale. O teto conta os dois
    e os efeitos dos ramos dos testes.
    """

    id: Id
    name: str
    description: str = ""
    on: Trigger
    when: list[RuleCondition] = []
    do: list[RuleStep] = Field(min_length=1, max_length=MAX_EFFECTS)
    otherwise: list[RuleStep] = []
    cycle_ack: CycleAck | None = None

    @model_validator(mode="after")
    def _effects_within_the_cap(self) -> "Rule":
        total = sum(1 for _ in walk_effects(self))
        if total > MAX_EFFECTS:
            raise ValueError(f"a regra tem {total} efeitos; o teto é {MAX_EFFECTS}")
        return self


class PlacedEffect(NamedTuple):
    """Um efeito (ou teste) de uma regra e onde ele mora.

    ``path`` é o caminho dentro da regra (``do.1.on_fail.0``); ``number``, a posição na ordem de leitura, de 1;
    ``tester``, num ramo de teste, é quem ele manda testar (ali ``actor`` é quem testou); fora de ramo, ``None``.
    """

    path: str
    number: int
    tester: Literal["actor", "each_character"] | None
    effect: Effect | RuleCheck


def walk_effects(rule: Rule) -> Iterator[PlacedEffect]:
    """Cada efeito da regra na ordem em que se lê, o teste antes dos ramos dele.

    O único percurso dos efeitos de uma regra: quem confere, procura ciclos ou fórmulas passa por aqui.
    """
    number = 0
    steps = [(f"do.{i}", s) for i, s in enumerate(rule.do)]
    steps += [(f"otherwise.{i}", s) for i, s in enumerate(rule.otherwise)]
    for path, step in steps:
        number += 1
        yield PlacedEffect(path, number, None, step)
        if isinstance(step, RuleCheck):
            for branch, effects in (("on_pass", step.on_pass), ("on_fail", step.on_fail)):
                for index, effect in enumerate(effects):
                    number += 1
                    yield PlacedEffect(f"{path}.{branch}.{index}", number, step.target, effect)
