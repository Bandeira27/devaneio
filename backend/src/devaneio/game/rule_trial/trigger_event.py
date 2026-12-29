"""O evento que dispara a regra testada, feito pelas ações do motor sobre a situação de exemplo.

Em etapas: ``plan`` completa o que o gatilho deixou em aberto (qual local, qual marco, quem), ``stage`` mostra a situação como
o evento a deixa, ``rewind`` e ``prepare`` a põem logo antes dele e ``fire`` o faz acontecer. Teste e conversa não rolam: o gatilho já diz se passou, então o evento entra pronto
no log. ``ImpossibleEventError`` explica, em português, o evento que esta campanha não deixa acontecer.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from devaneio.engine import (
    EngineError,
    TargetKind,
    activate_beat,
    apply_damage,
    change_resource,
    complete_beat,
    end_turn,
    fail_beat,
    give_item,
    heal,
    move,
    npc_locations,
    open_topics,
    reveal_fact,
    take_item,
)
from devaneio.rules import CheckOutcome, RuleSystem, declared_resources
from devaneio.schema import (
    Beat,
    BeatStatus,
    Campaign,
    Character,
    Event,
    FactDef,
    GameState,
    NpcState,
    OnBeat,
    OnCheck,
    OnDamage,
    OnHeal,
    OnItem,
    OnMove,
    OnResourceChanged,
    OnReveal,
    OnTalk,
    OnTurnEnd,
    Resource,
    Topic,
    Trigger,
    can_see,
)

# Quem age ou recebe: o tipo e o id.
Actor = tuple[TargetKind, str]

SOURCE = "teste"
SAMPLE_ITEM = "item de exemplo"
_NOT_NOW = "Esse evento não acontece nesta situação."
_TOPIC_CLOSED = (
    "Esse assunto não está aberto nesta situação: o NPC precisa estar de pé e junto do grupo, e as condições do "
    "assunto precisam valer."
)


class ImpossibleEventError(ValueError):
    """O evento do gatilho não tem como acontecer nesta campanha, ou não nesta situação."""


@dataclass(frozen=True)
class Plan:
    """O evento com tudo o que o gatilho deixou em aberto já escolhido; cada tipo de evento usa só os campos dele."""

    trigger: Trigger
    actor: Actor
    route: tuple[str, str] | None = None
    resource: Resource | None = None
    step: int = 0
    target_id: str = ""
    topic_id: str = ""


def routes(campaign: Campaign, trigger: OnMove) -> list[tuple[str, str]]:
    """Os caminhos (de, para) que o gatilho aceita, os que saem do local inicial primeiro."""
    known = {place.id for place in campaign.locations}
    found = [
        (place.id, to)
        for place in campaign.locations
        for to in place.connections
        if to in known
        and to != place.id
        and trigger.from_location_id in (None, place.id)
        and trigger.to_location_id in (None, to)
    ]
    return sorted(found, key=lambda route: route[0] != campaign.start_location_id)


def plan(
    campaign: Campaign,
    rules: RuleSystem,
    trigger: Trigger,
    actor: Actor,
    *,
    destination: str | None,
    asked_resource: str | None,
    down: bool,
) -> Plan:
    """Escolhe o que o gatilho deixou em aberto.

    ``destination`` é o local escolhido para um gatilho de ir a qualquer lugar; ``asked_resource``, o recurso que a regra
    consulta, preferido num gatilho de qualquer recurso; e ``down``, se o recurso desce quando o gatilho não diz.
    """
    if isinstance(trigger, OnMove):
        possible = routes(campaign, trigger)
        chosen = [route for route in possible if route[1] == destination] or possible
        if not chosen:
            raise ImpossibleEventError(_no_route(campaign, trigger))
        return Plan(trigger, actor, route=chosen[0])
    if isinstance(trigger, OnResourceChanged):
        resource = _resource(campaign, rules, trigger, asked_resource)
        falls = trigger.direction == "down" or (trigger.direction is None and down)
        return Plan(trigger, actor, resource=resource, step=-1 if falls else 1)
    if isinstance(trigger, OnBeat):
        return Plan(trigger, actor, target_id=trigger.beat_id or _first(campaign.beats, "marco"))
    if isinstance(trigger, OnReveal):
        return Plan(trigger, actor, target_id=trigger.fact_id or _first(campaign.facts, "fato"))
    if isinstance(trigger, OnCheck):
        return Plan(trigger, actor, target_id=trigger.skill_id or rules.skills[0].id)
    if isinstance(trigger, OnTalk):
        npc_id, topic_id = _topic(campaign, trigger)
        return Plan(trigger, actor, target_id=npc_id, topic_id=topic_id)
    return Plan(trigger, actor)


def resource_range(resource: Resource, step: int) -> tuple[int, int]:
    """Os limites do recurso logo depois da mudança: quem acabou de subir não está no mínimo."""
    if step > 0:
        return resource.min + 1, resource.max
    return resource.min, resource.max - 1


def settled_beats(campaign: Campaign, plan: Plan) -> frozenset[str]:
    """Os marcos cujo ponto o próprio evento decide: o dele e os que ele exige concluídos."""
    if not isinstance(plan.trigger, OnBeat):
        return frozenset()
    beat = next(b for b in campaign.beats if b.id == plan.target_id)
    return frozenset({beat.id, *beat.requires})


def topic_of(campaign: Campaign, plan: Plan) -> Topic | None:
    """O assunto da conversa do gatilho, se o evento é uma."""
    if not isinstance(plan.trigger, OnTalk):
        return None
    talk = next(n.talk for n in campaign.npcs if n.id == plan.target_id)
    return next((t for t in talk.topics if t.id == plan.topic_id), None) if talk else None


def stage(state: GameState, campaign: Campaign, rules: RuleSystem, plan: Plan) -> None:
    """Põe em ``state`` o que o evento terá deixado: é daí que saem os valores de partida dos ajustes.

    A conversa pressupõe o grupo junto do NPC e, salvo num assunto de trégua, ele sem hostilidade.
    """
    if plan.route is not None:
        state.current_location_id = plan.route[1]
    if isinstance(plan.trigger, OnTurnEnd):
        state.turn += 1
    if isinstance(plan.trigger, OnTalk):
        npc = next(n for n in campaign.npcs if n.id == plan.target_id)
        state.current_location_id = npc.location_id or state.current_location_id
        topic = topic_of(campaign, plan)
        if topic is not None and not topic.parley:
            speaker = state.npcs[npc.id]
            speaker.disposition = max(speaker.disposition, rules.dispositions.hostile_below)
    if isinstance(plan.trigger, OnItem) and plan.trigger.event == "item_lost":
        bag = state.characters[plan.actor[1]].inventory
        if plan.trigger.item in bag:
            bag.remove(plan.trigger.item)
    if plan.resource is not None:
        values = holder(state, plan.actor).resources
        low, high = resource_range(plan.resource, plan.step)
        values[plan.resource.id] = min(high, max(low, values[plan.resource.id] + plan.step))


def rewind(state: GameState, plan: Plan) -> None:
    """Desfaz em ``state`` o que o evento vai fazer: a situação descreve o que a regra vê depois dele.

    Só o que se mede (local, valor, turno, vida de quem cai); marcos, fatos e itens ficam para ``prepare``.
    """
    kind, who = plan.actor
    if plan.route is not None:
        state.current_location_id = plan.route[0]
    if isinstance(plan.trigger, OnTurnEnd):
        state.turn = max(0, state.turn - 1)
    if plan.resource is not None:
        holder(state, plan.actor).resources[plan.resource.id] -= plan.step
    if isinstance(plan.trigger, OnDamage) and kind == "npc" and not state.npcs[who].alive:
        state.npcs[who].alive = True
        state.npcs[who].hp = 1  # o golpe do evento é o que derruba


def prepare(state: GameState, campaign: Campaign, plan: Plan) -> None:
    """Deixa ``state`` pronto para o evento: o marco no ponto certo, o fato oculto, o ferido, o item na mão."""
    trigger = plan.trigger
    if isinstance(trigger, OnBeat):
        starting = trigger.event == "beat_activated"
        state.beats[plan.target_id] = BeatStatus.PENDING if starting else BeatStatus.ACTIVE
        for required in next(b.requires for b in campaign.beats if b.id == plan.target_id):
            state.beats[required] = BeatStatus.DONE
    elif isinstance(trigger, OnReveal):
        state.revealed_facts.pop(plan.target_id, None)
    elif isinstance(trigger, OnHeal):
        hurt = holder(state, plan.actor)
        hurt.hp = min(hurt.hp, hurt.max_hp - 1)
    elif isinstance(trigger, OnItem) and trigger.event == "item_lost":
        state.characters[plan.actor[1]].inventory.append(trigger.item or SAMPLE_ITEM)


def fire(state: GameState, campaign: Campaign, rules: RuleSystem, plan: Plan) -> GameState:
    """O estado depois do evento; ``ImpossibleEventError`` se o motor o recusa nesta situação."""
    try:
        return _fire(state, campaign, rules, plan)
    except EngineError:
        raise ImpossibleEventError(_NOT_NOW) from None


def _fire(state: GameState, campaign: Campaign, rules: RuleSystem, plan: Plan) -> GameState:
    trigger, (kind, who) = plan.trigger, plan.actor
    if plan.route is not None:
        return move(state, campaign, to_location_id=plan.route[1]).state
    if plan.resource is not None:
        return change_resource(
            state,
            campaign,
            rules,
            target_kind=kind,
            target_id=who,
            resource_id=plan.resource.id,
            by=plan.step,
        ).state
    if isinstance(trigger, OnDamage):
        return apply_damage(
            state, campaign, target_kind=kind, target_id=who, amount=1, source=SOURCE
        ).state
    if isinstance(trigger, OnHeal):
        return heal(state, campaign, target_kind=kind, target_id=who, amount=1, source=SOURCE).state
    if isinstance(trigger, OnTurnEnd):
        return end_turn(state)
    if isinstance(trigger, OnBeat):
        change = {
            "beat_activated": activate_beat,
            "beat_done": complete_beat,
            "beat_failed": fail_beat,
        }[trigger.event]
        return change(state, campaign, beat_id=plan.target_id).state
    if isinstance(trigger, OnReveal):
        return reveal_fact(state, campaign, fact_id=plan.target_id).state
    if isinstance(trigger, OnItem):
        handle = give_item if trigger.event == "item_gained" else take_item
        return handle(state, character_id=who, item=trigger.item or SAMPLE_ITEM).state
    if isinstance(trigger, OnCheck):
        if kind == "npc" and not state.npcs[who].alive:
            raise ImpossibleEventError(_NOT_NOW)
        return _logged(state, _check(state, campaign, rules, plan, trigger.passed is not False))
    if isinstance(trigger, OnTalk):
        return _logged(state, *_talk(state, campaign, rules, plan, trigger.passed is not False))
    raise ImpossibleEventError("Este gatilho ainda não se testa.")


def check_event(
    state: GameState, rules: RuleSystem, *, actor: Actor, name: str, skill_id: str, passed: bool
) -> Event:
    """Um teste já resolvido, sem rolar: o log guarda quem testou, em quê e se passou."""
    skill = next((s.name for s in rules.skills if s.id == skill_id), skill_id)
    outcome = CheckOutcome.SUCCESS if passed else CheckOutcome.FAILURE
    return Event(
        turn=state.turn,
        kind="check",
        text=f"{name} {'passa' if passed else 'falha'} num teste de {skill}.",
        data={
            "actor_kind": actor[0],
            "actor_id": actor[1],
            "npc_locations": npc_locations(state, actor),
            "skill_id": skill_id,
            "outcome": outcome.value,
        },
    )


def _check(
    state: GameState, campaign: Campaign, rules: RuleSystem, plan: Plan, passed: bool
) -> Event:
    name = actor_name(state, campaign, plan.actor)
    return check_event(
        state, rules, actor=plan.actor, name=name, skill_id=plan.target_id, passed=passed
    )


def _talk(
    state: GameState, campaign: Campaign, rules: RuleSystem, plan: Plan, passed: bool
) -> list[Event]:
    """A conversa, depois do teste do assunto, se ele tem um; só a que a mesa aceitaria."""
    npc = next(n for n in campaign.npcs if n.id == plan.target_id)
    topic = next(
        (t for t in open_topics(state, campaign, rules, npc.id) if t.id == plan.topic_id), None
    )
    if topic is None:
        raise ImpossibleEventError(_TOPIC_CLOSED)
    name = actor_name(state, campaign, plan.actor)
    talked = Event(
        turn=state.turn,
        kind="talk",
        text=f"{name} fala com {npc.name} sobre {topic.label}.",
        data={
            "actor_kind": plan.actor[0],
            "actor_id": plan.actor[1],
            "npc_id": npc.id,
            "target_kind": "npc",
            "target_id": npc.id,
            "npc_locations": npc_locations(state, ("npc", npc.id)),
            "topic_id": topic.id,
            "passed": passed,
        },
    )
    if topic.check is None:
        return [talked]
    skill = topic.check.skill
    tested = check_event(state, rules, actor=plan.actor, name=name, skill_id=skill, passed=passed)
    return [tested, talked]


def _logged(state: GameState, *events: Event) -> GameState:
    return state.model_copy(update={"events": [*state.events, *events]})


def actor_name(state: GameState, campaign: Campaign, actor: Actor) -> str:
    """O nome de quem age na situação."""
    kind, who = actor
    if kind == "character":
        return state.characters[who].name
    return next(n.name for n in campaign.npcs if n.id == who)


def holder(state: GameState, actor: Actor) -> Character | NpcState:
    """Quem é, no estado: o personagem ou o NPC."""
    kind, who = actor
    return state.characters[who] if kind == "character" else state.npcs[who]


def _first(items: Sequence[Beat] | Sequence[FactDef], one: str) -> str:
    if not items:
        raise ImpossibleEventError(f"Esta campanha não tem nenhum {one}.")
    return items[0].id


def _resource(
    campaign: Campaign, rules: RuleSystem, trigger: OnResourceChanged, asked: str | None
) -> Resource:
    """O recurso que muda. Só um que todos veem: mudança escondida não dispara regra."""
    public = [
        r
        for r in declared_resources(rules, campaign)
        if can_see(r, host=False, owner=False) and r.min < r.max
    ]
    wanted = trigger.resource or asked
    found = next((r for r in public if r.id == wanted), None)
    if found is None and trigger.resource is None and public:
        found = public[0]
    if found is None:
        raise ImpossibleEventError(
            "Nenhum recurso que todos veem pode mudar aqui, e só esses disparam regras."
        )
    return found


def _topic(campaign: Campaign, trigger: OnTalk) -> tuple[str, str]:
    """O NPC e o assunto da conversa: os do gatilho, ou os primeiros que houver."""
    for npc in campaign.npcs:
        if trigger.npc_id not in (None, npc.id) or npc.talk is None:
            continue
        for topic in npc.talk.topics:
            if trigger.topic_id in (None, topic.id):
                return npc.id, topic.id
    if trigger.npc_id is None:
        raise ImpossibleEventError("Nenhum NPC desta campanha tem assunto para conversar.")
    raise ImpossibleEventError("Esse NPC não tem assunto para conversar.")


def _no_route(campaign: Campaign, trigger: OnMove) -> str:
    names = {place.id: place.name for place in campaign.locations}
    away, to = trigger.from_location_id, trigger.to_location_id
    if away and to:
        return f"Nenhum caminho leva de {names.get(away, away)} a {names.get(to, to)}."
    if to:
        return f"Nenhum caminho leva a {names.get(to, to)}."
    if away:
        return f"Nenhum caminho sai de {names.get(away, away)}."
    return "Nenhum local desta campanha tem caminho para outro."
