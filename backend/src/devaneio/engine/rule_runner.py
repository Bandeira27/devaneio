"""O interpretador das regras "quando... então...": eventos novos entram, efeitos saem.

Puro como as outras ações: recebe o estado, devolve estado novo e os textos, sem I/O; os dados de
uma fórmula saem do ``Rng`` do estado. Quem dispara é ``game`` (depois de cada comando); aqui só se
interpreta. Cada efeito delega a uma ação que já existe (``apply_damage``, ``change_resource``...); os testes que a
regra pede e os ramos deles rodam em ``rule_steps.py``.

- **Ordem:** os eventos novos em ordem, e para cada um as regras na ordem da lista (sistema, depois
  campanha); o que um efeito gera entra no fim da fila (em largura). Mesma partida, mesmo resultado.
- **Uma vez por origem e por pessoa:** cada regra dispara no máximo uma vez por evento de origem (o
  do comando ou o de um marco ou fato) e por actor, por mais que a cascata volte a ela: um efeito que
  fere todo o grupo faz "quando alguém sofre dano" valer para cada um. O "senão" (``otherwise``) gasta a mesma vez:
  quem rodou um não roda o outro.
- **Trava:** passou de ``MAX_STEPS`` disparos ou de ``MAX_EVENTS`` eventos gerados numa ação, o
  motor para e registra ``rule_limit``. Não é limite de desenho (a carga acusa os ciclos); só
  garante que a mesa nunca trava.
- **Efeito que não se aplica é pulado:** curar quem está cheio, ferir por zero, revelar o já
  revelado, dar item a NPC. A regra segue com os outros efeitos. Só o efeito de marco que vem cedo
  demais (o marco ainda pendente: concluir sem estar ativo, ativar sem os exigidos) deixa rastro, o
  evento ``rule_skipped``, que só o anfitrião vê: nada o fará valer depois, e a campanha pode travar. O dado de uma fórmula já rolou
  quando o efeito é pulado: a partida continua reproduzível, só não há evento.
- **Mudança de recurso que o grupo não vê não dispara regra:** o efeito, que todos veem, a revelaria.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from devaneio.rules import (
    RuleSystem,
    all_rules,
    declared_resources,
)
from devaneio.schema import (
    EVENTS_WITH_ACTOR,
    BeatEffect,
    BeatStatus,
    Campaign,
    Event,
    GameState,
    OnBeat,
    OnCheck,
    OnItem,
    OnMove,
    OnResourceChanged,
    OnReveal,
    OnTalk,
    Rule,
    Trigger,
    can_see,
)

from .conditions import PASSED, rule_holds
from .effects import EarlyBeat, Who
from .rule_steps import run_steps

# Disparos de regra e eventos gerados por elas numa ação, no máximo. Altos de propósito: só existem
# para a mesa nunca travar (cada efeito copia o estado; um arquivo com muitos efeitos por regra e
# muitos personagens pesaria mesmo sem ciclo).
MAX_STEPS = 100
MAX_EVENTS = 200


@dataclass(frozen=True)
class RuleBudget:
    """O que uma ação já gastou de regras: disparos, eventos gerados e quem já disparou por qual origem.

    Atravessa as voltas de ``game`` (regras, marcos e fatos, regras de novo) numa mesma ação: cada
    ``apply_rules`` recebe o de antes e devolve o novo em ``RuleRun.budget``, sem mudar o que recebeu.
    """

    steps: int = 0
    events: int = 0
    fired: frozenset[tuple[int, str, Who | None]] = frozenset()
    limited: bool = False


@dataclass(frozen=True)
class RuleAttempt:
    """Uma regra que ouviu um evento: se as condições valeram e o que ela rodou.

    ``before`` é o estado em que as condições foram conferidas, com ``actor`` no papel de quem o evento afeta. O que a
    regra gerou são os eventos de ``first_event`` até antes de ``end_event`` no log final.
    """

    rule_id: str
    actor: Who | None
    ran: Literal["then", "otherwise", "none"]
    before: GameState
    first_event: int
    end_event: int


@dataclass(frozen=True)
class RuleRun:
    """O estado depois das regras, os textos dos efeitos na ordem e o orçamento que sobrou.

    ``attempts`` é o rastro, na ordem em que as regras foram conferidas; vazio se não foi pedido.
    """

    state: GameState
    texts: tuple[str, ...]
    budget: RuleBudget
    attempts: tuple[RuleAttempt, ...] = ()


def apply_rules(
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    *,
    since: int,
    budget: RuleBudget,
    trace: bool = False,
) -> RuleRun:
    """Aplica as regras aos eventos do log a partir de ``since`` (e aos que elas gerarem).

    ``budget`` é o que esta ação já gastou; o gasto novo volta em ``RuleRun.budget``. Ao passar de
    ``MAX_STEPS`` disparos ou de ``MAX_EVENTS`` eventos gerados, o estado ganha um ``rule_limit`` e o
    orçamento fica ``limited``: a cascata para ali. Com ``trace``, o resultado traz também o rastro de cada regra que
    ouviu um evento, disparando ou não; ele guarda estados inteiros, por isso a mesa não o pede.
    """
    ordered = all_rules(rules, campaign)
    if not ordered or budget.limited:
        return RuleRun(state, (), budget)
    public = {
        r.id for r in declared_resources(rules, campaign) if can_see(r, host=False, owner=False)
    }
    steps, events, fired = budget.steps, budget.events, set(budget.fired)
    texts: list[str] = []
    attempts: list[RuleAttempt] = []
    # Cada evento novo é a sua própria origem; o que a cascata gera herda a origem de quem a gerou.
    queue = [(index, index) for index in range(since, len(state.events))]
    position = 0
    while position < len(queue):
        index, origin = queue[position]
        position += 1
        event = state.events[index]
        for rule in ordered:
            if not _matches(rule.on, event, public):
                continue
            actor = _actor(event)
            if (origin, rule.id, actor) in fired:
                continue
            holds = all(rule_holds(c, state, rules, actor) for c in rule.when)
            if not holds and not rule.otherwise:
                if trace:
                    end = len(state.events)
                    attempts.append(RuleAttempt(rule.id, actor, "none", state, end, end))
                continue
            fired.add((origin, rule.id, actor))
            steps += 1
            checked, before = state, len(state.events)
            if steps <= MAX_STEPS:
                state, more = run_steps(
                    rule.do if holds else rule.otherwise,
                    state,
                    campaign,
                    rules,
                    actor,
                    early=_trace(campaign, rule),
                    room=MAX_EVENTS - events,
                )
                texts += more
            events += len(state.events) - before
            limited = steps > MAX_STEPS or events > MAX_EVENTS
            if limited:
                state = _limit(state, rule)
                texts.append(state.events[-1].text)
            if trace:
                ran: Literal["then", "otherwise"] = "then" if holds else "otherwise"
                end = len(state.events)
                attempts.append(RuleAttempt(rule.id, actor, ran, checked, before, end))
            if limited:
                spent = RuleBudget(steps, events, frozenset(fired), True)
                return RuleRun(state, tuple(texts), spent, tuple(attempts))
            queue += [(new, origin) for new in range(before, len(state.events))]
    spent = RuleBudget(steps, events, frozenset(fired))
    return RuleRun(state, tuple(texts), spent, tuple(attempts))


def _matches(trigger: Trigger, event: Event, public: set[str]) -> bool:
    """O evento é do tipo do gatilho e passa nos filtros dele."""
    if event.kind != trigger.event:
        return False
    data = event.data
    if isinstance(trigger, OnMove):
        return _fits(trigger.to_location_id, data.get("to_location_id")) and _fits(
            trigger.from_location_id, data.get("from_location_id")
        )
    if isinstance(trigger, OnCheck):
        passed = data.get("outcome") in PASSED
        return _fits(trigger.skill_id, data.get("skill_id")) and _fits(trigger.passed, passed)
    if isinstance(trigger, OnResourceChanged):
        resource = data.get("resource_id")
        direction = "up" if int(data.get("delta", 0)) > 0 else "down"
        return (
            resource in public
            and _fits(trigger.resource, resource)
            and _fits(trigger.direction, direction)
        )
    if isinstance(trigger, OnBeat):
        return _fits(trigger.beat_id, data.get("beat_id"))
    if isinstance(trigger, OnReveal):
        return _fits(trigger.fact_id, data.get("fact_id"))
    if isinstance(trigger, OnItem):
        return _fits(trigger.item, data.get("item"))
    if isinstance(trigger, OnTalk):
        return (
            data.get("free") is not True  # a conversa sem tópico nunca dispara regra
            and _fits(trigger.npc_id, data.get("npc_id"))
            and _fits(trigger.topic_id, data.get("topic_id"))
            and _fits(trigger.passed, data.get("passed"))
        )
    return True


def _fits(wanted: object, found: object) -> bool:
    """Filtro ausente aceita qualquer valor; presente, só o igual."""
    return wanted is None or wanted == found


def _actor(event: Event) -> Who | None:
    """Quem o evento afeta: quem testou ou falou, quem recebeu, quem carrega o recurso ou o item."""
    if event.kind not in EVENTS_WITH_ACTOR:
        return None
    keys = (
        ("actor_kind", "actor_id")
        if event.kind in ("check", "talk")
        else ("target_kind", "target_id")
    )
    kind, who = event.data.get(keys[0]), event.data.get(keys[1])
    if who is None:
        return None
    if kind == "character":
        return ("character", str(who))
    if kind == "npc":
        return ("npc", str(who))
    return None


_BEAT_VERBS = {"activate_beat": "ativar", "complete_beat": "concluir", "fail_beat": "fazer falhar"}


def _trace(campaign: Campaign, rule: Rule) -> EarlyBeat:
    """O rastro de um efeito de marco cedo demais, no nome desta regra."""

    def leave(state: GameState, effect: BeatEffect) -> tuple[GameState, list[str]]:
        return _skipped(state, campaign, rule, effect)

    return leave


def _skipped(
    state: GameState, campaign: Campaign, rule: Rule, effect: BeatEffect
) -> tuple[GameState, list[str]]:
    """O rastro de um efeito de marco que veio cedo demais: o anfitrião sabe que ele foi pulado e por quê."""
    beat = next(b for b in campaign.beats if b.id == effect.beat_id)
    missing = [
        next((b.title for b in campaign.beats if b.id == r), r)
        for r in beat.requires
        if state.beats.get(r) is not BeatStatus.DONE
    ]
    if effect.effect == "activate_beat" and missing:
        why = f"faltam concluir {', '.join(missing)}"
    else:
        why = "o marco ainda não está ativo"
    text = (
        f"A regra '{rule.name or rule.id}' tentou {_BEAT_VERBS[effect.effect]} o marco "
        f"'{beat.title}', mas {why}: o efeito foi pulado e nada o refará."
    )
    new_state = state.model_copy(deep=True)
    new_state.events.append(
        Event(
            turn=state.turn,
            kind="rule_skipped",
            text=text,
            data={"rule_id": rule.id, "effect": effect.effect, "beat_id": effect.beat_id},
        )
    )
    return new_state, [text]


def _limit(state: GameState, rule: Rule) -> GameState:
    """O evento que avisa o anfitrião de que a trava parou a cascata."""
    text = (
        f"As regras pararam aqui: passaram de {MAX_STEPS} disparos ou de {MAX_EVENTS} efeitos numa "
        f"só ação (a última foi '{rule.id}'). Confira os ciclos e o tamanho das regras."
    )
    new_state = state.model_copy(deep=True)
    new_state.events.append(
        Event(
            turn=state.turn,
            kind="rule_limit",
            text=text,
            data={"rule_id": rule.id},
        )
    )
    return new_state
