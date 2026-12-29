"""A situação de exemplo: o começo da campanha com um personagem, mais os ajustes do que a regra consulta.

Os valores dos ajustes são os que a regra vai ver, isto é, depois do evento; por isso a situação é montada como o evento a
deixa, recebe os ajustes e só então volta para logo antes dele.
"""

from __future__ import annotations

from collections.abc import Iterator, Sequence
from dataclasses import dataclass

from devaneio.engine import advance_beats, initial_state, reveal_facts
from devaneio.rng import Rng
from devaneio.rules import RuleSystem, declared_resources, evaluate, parse
from devaneio.schema import (
    AllOf,
    AnyOf,
    AtLocation,
    Campaign,
    Character,
    GameState,
    Not,
    OnMove,
    OnResourceChanged,
    Rule,
    RuleAllOf,
    RuleAnyOf,
    RuleNot,
    walk_effects,
)

from .dials import (
    RESOURCE_CONDITIONS,
    SAMPLE,
    SAMPLE_ID,
    SAMPLE_NAME,
    Adjust,
    AnyCondition,
    Dial,
    DialMaker,
    Knob,
    choice,
    options,
)
from .trigger_event import Actor, Plan, plan, prepare, rewind, routes, stage, topic_of

SETUP_SEED = 0
# Os eventos que acontecem também com um NPC; nos outros, quem age é sempre um personagem.
_ANYONE = frozenset({"check", "damage", "heal", "resource_changed"})


@dataclass(frozen=True)
class Situation:
    """O estado logo antes do evento, o evento planejado e os ajustes com os valores em uso."""

    state: GameState
    plan: Plan
    knobs: tuple[Knob, ...]


def build(campaign: Campaign, rules: RuleSystem, rule: Rule, adjust: Adjust) -> Situation:
    """A situação da regra com os ajustes dados; ``ImpossibleEventError`` se o evento dela não pode acontecer."""
    asked = list(_leaves(rule.when))
    who = _who(campaign, rule, asked, adjust)
    where = _destination(campaign, rule, asked, adjust)
    way = _direction(rule, asked, adjust)
    event = plan(
        campaign,
        rules,
        rule.on,
        _actor(who),
        destination=str(where.value) if where else None,
        asked_resource=next(
            (c.resource for c in asked if isinstance(c, RESOURCE_CONDITIONS)), None
        ),
        down=way is not None and way.value == "down",
    )
    state = _opening(campaign, rules)
    stage(state, campaign, rules, event)

    topic = topic_of(campaign, event)
    everything = [*asked, *_leaves(topic.when)] if topic else asked
    make = DialMaker(everything, state, campaign, rules, event, adjust)
    dials: dict[str, Dial] = {}
    if _asks_place(everything) and not isinstance(rule.on, OnMove):
        dials["location"] = make.place()
    for condition in everything:
        dial = make.of(condition)
        if dial is not None:
            dials.setdefault(dial.knob.id, dial)
    for dial in dials.values():
        if not dial.past:
            dial.put(state)

    rewind(state, event)
    for dial in dials.values():
        if dial.past:
            dial.put(state)
    state = _told(state, campaign)
    for knob_id, dial in dials.items():
        if knob_id.startswith("beat_done:"):  # a história pode tê-lo concluído: vale o ajuste
            dial.put(state)
    prepare(state, campaign, event)
    asked_first = [knob for knob in (who, where, way) if knob is not None]
    return Situation(state, event, (*asked_first, *(d.knob for d in dials.values())))


def _who(
    campaign: Campaign, rule: Rule, asked: Sequence[AnyCondition], adjust: Adjust
) -> Knob | None:
    """Com quem o evento acontece, se ele pode ser com um NPC e a regra se importa."""
    if rule.on.event not in _ANYONE or not _cares_who(rule, asked):
        return None
    people = [("character", SAMPLE_NAME), *((f"npc:{n.id}", n.name) for n in campaign.npcs)]
    return choice(Knob("actor", "Com quem acontece", "character", options=options(people)), adjust)


def _actor(who: Knob | None) -> Actor:
    if who is None or who.value == "character":
        return SAMPLE
    return "npc", str(who.value).removeprefix("npc:")


def _destination(
    campaign: Campaign, rule: Rule, asked: Sequence[AnyCondition], adjust: Adjust
) -> Knob | None:
    """Para onde o grupo vai, se o gatilho deixa em aberto e a regra pergunta o local."""
    if not isinstance(rule.on, OnMove) or not _asks_place(asked):
        return None
    possible = routes(campaign, rule.on)
    reachable = {to for _, to in possible}
    if len(reachable) < 2:
        return None
    places = options([(p.id, p.name) for p in campaign.locations if p.id in reachable])
    knob = Knob("location", "Para onde o grupo vai", possible[0][1], options=places)
    return choice(knob, adjust)


def _direction(rule: Rule, asked: Sequence[AnyCondition], adjust: Adjust) -> Knob | None:
    """Se o recurso sobe ou desce, quando o gatilho não diz e a regra olha algum recurso."""
    if not isinstance(rule.on, OnResourceChanged) or rule.on.direction is not None:
        return None
    if not any(isinstance(c, RESOURCE_CONDITIONS) for c in asked):
        return None
    ways = options([("up", "Sobe"), ("down", "Desce")])
    return choice(Knob("direction", "O recurso", "up", options=ways), adjust)


def _asks_place(asked: Sequence[AnyCondition]) -> bool:
    return any(isinstance(c, AtLocation) for c in asked)


def _opening(campaign: Campaign, rules: RuleSystem) -> GameState:
    """A mesa ao começar, com um personagem de atributos padrão (que não precisa gastar os pontos do sistema)."""
    attributes = {a.id: a.default for a in rules.attributes}
    resources = {r.id: r.default for r in declared_resources(rules, campaign)}
    hp = max(1, evaluate(parse(rules.max_hp), attributes | resources, Rng(SETUP_SEED)).total)
    sample = Character(
        id=SAMPLE_ID,
        name=SAMPLE_NAME,
        attributes=attributes,
        hp=hp,
        max_hp=hp,
        resources=resources,
        inventory=list(campaign.starting_kit),
    )
    return _told(initial_state(campaign, rules, SETUP_SEED, [sample]), campaign)


def _told(state: GameState, campaign: Campaign) -> GameState:
    """Os marcos e fatos que esta situação já teria provocado, para não parecerem obra da regra."""
    while True:
        before = len(state.events)
        state, _ = advance_beats(state, campaign)
        state, _ = reveal_facts(state, campaign)
        if len(state.events) == before:
            return state


def _leaves(conditions: Sequence[AnyCondition]) -> Iterator[AnyCondition]:
    """As condições simples, tirando-as dos grupos e das negações."""
    for condition in conditions:
        if isinstance(condition, (AnyOf, AllOf, RuleAnyOf, RuleAllOf)):
            yield from _leaves(condition.of)
        elif isinstance(condition, (Not, RuleNot)):
            yield from _leaves([condition.condition])
        else:
            yield condition


def _cares_who(rule: Rule, asked: Sequence[AnyCondition]) -> bool:
    """A regra cita quem o evento afeta, numa condição ou num efeito fora dos ramos de um teste de cada personagem."""
    if any(isinstance(c, RESOURCE_CONDITIONS) and c.who == "actor" for c in asked):
        return True
    return any(
        getattr(placed.effect, "target", None) == "actor" and placed.tester != "each_character"
        for placed in walk_effects(rule)
    )
