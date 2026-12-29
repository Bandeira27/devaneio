"""O teste de uma regra: monta a situação, faz o evento, roda as regras como a mesa e conta o que houve."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from devaneio.engine import EngineError, RuleAttempt, rule_holds
from devaneio.rules import ExpressionError, Phrases, RuleSystem, all_rules
from devaneio.schema import (
    AtLocation,
    BeatActive,
    BeatDone,
    BeatFailed,
    BeatStatus,
    Campaign,
    CheckPassed,
    FactRevealed,
    GameState,
    NpcDown,
    NpcHostile,
    OnTurnEnd,
    Rule,
    RuleAllOf,
    RuleAnyOf,
    RuleAttributeAtLeast,
    RuleAttributeAtMost,
    RuleCarriesItem,
    RuleCondition,
    RuleNot,
    RuleResourceAtLeast,
    RuleResourceAtMost,
    TurnAtLeast,
)

from ..commands.settle import Settled, settle_state
from .dials import SAMPLE, SAMPLE_ID, Adjust, Knob
from .situation import build
from .trigger_event import ImpossibleEventError, fire, holder

_BEAT_STATUS = {
    BeatStatus.PENDING: "não começou",
    BeatStatus.ACTIVE: "está em andamento",
    BeatStatus.DONE: "está concluído",
    BeatStatus.FAILED: "falhou",
}


_NEVER_REACHED = "As outras regras passaram do limite de uma ação antes de chegar nesta."
_CANNOT_START = "A campanha não consegue começar com este sistema de regras."


class UnknownRuleError(ValueError):
    """A campanha não tem a regra pedida."""


@dataclass(frozen=True)
class CheckedCondition:
    """Uma condição conferida: a frase, como a mesa estava (vazio num grupo) e, num grupo, as de dentro.

    ``holds`` é da condição como está escrita, com o "não" dela.
    """

    text: str
    found: str
    holds: bool
    inner: tuple[CheckedCondition, ...] = ()


@dataclass(frozen=True)
class OtherRule:
    """Uma regra que rodou na mesma ação, com o que ela mudou: outra, ou a própria de novo (com outra pessoa)."""

    id: str
    name: str
    changes: tuple[str, ...]


@dataclass(frozen=True)
class TrialOutcome:
    """O que a regra fez, à parte do que fizeram as outras (``others``) e os marcos e fatos (``story``).

    ``rolled`` diz que houve dado: outra semente pode dar outro resultado.
    """

    ran: Literal["then", "otherwise", "none"]
    conditions: tuple[CheckedCondition, ...]
    changes: tuple[str, ...]
    others: tuple[OtherRule, ...]
    story: tuple[str, ...]
    rolled: bool


@dataclass(frozen=True)
class RuleTrial:
    """O teste de uma regra: o gatilho em frase, o evento que aconteceu, os ajustes e o resultado.

    Quando o evento não pode acontecer, ``problem`` diz por quê e ``event`` e ``outcome`` são ``None``.
    """

    trigger: str
    knobs: tuple[Knob, ...]
    event: str | None
    problem: str | None
    outcome: TrialOutcome | None


def try_rule(
    campaign: Campaign,
    rules: RuleSystem,
    rule_id: str,
    *,
    adjust: Adjust,
    seed: int,
) -> RuleTrial:
    """Testa uma regra da campanha, já validada, numa situação de exemplo; não grava nada.

    ``adjust`` são os valores escolhidos, pelo id de cada ``Knob``; ``seed`` é a semente dos dados. O personagem de exemplo
    está sozinho. ``UnknownRuleError`` se a regra não é da campanha.
    """
    rule = next((r for r in campaign.rules if r.id == rule_id), None)
    if rule is None:
        raise UnknownRuleError(f"a campanha não tem a regra '{rule_id}'")
    trigger = Phrases(campaign, rules).trigger(rule.on)
    try:
        situation = build(campaign, rules, rule, adjust)
    except ImpossibleEventError as exc:
        return RuleTrial(trigger, (), None, str(exc), None)
    except (EngineError, ExpressionError):
        return RuleTrial(trigger, (), None, _CANNOT_START, None)
    start = situation.state.model_copy(update={"rng_seed": seed, "rng_draws": 0})
    try:
        happened = fire(start, campaign, rules, situation.plan)
    except ImpossibleEventError as exc:
        return RuleTrial(trigger, situation.knobs, None, str(exc), None)
    since = len(start.events)
    # Como na mesa: ao fim do turno, marcos e fatos só correm se uma regra mudou algo.
    settled = settle_state(
        happened,
        campaign,
        rules,
        since=since,
        story=not isinstance(rule.on, OnTurnEnd),
        trace=True,
    )
    mine = [a for a in settled.attempts if a.rule_id == rule.id]
    if not mine:
        return RuleTrial(trigger, situation.knobs, None, _NEVER_REACHED, None)
    # A primeira vez que ela rodou; sem nenhuma, a primeira em que ouviu o evento e as condições não valeram.
    main = next((a for a in mine if a.ran != "none"), mine[0])
    outcome = _outcome(campaign, rules, rule, settled, main)
    return RuleTrial(trigger, situation.knobs, happened.events[-1].text, None, outcome)


def _outcome(
    campaign: Campaign, rules: RuleSystem, rule: Rule, settled: Settled, main: RuleAttempt
) -> TrialOutcome:
    names = {r.id: r.name or r.id for r in all_rules(rules, campaign)}
    return TrialOutcome(
        ran=main.ran,
        conditions=_checked(Phrases(campaign, rules), rule.when, main),
        changes=_changes(settled.state, main),
        others=tuple(
            OtherRule(a.rule_id, names[a.rule_id], _changes(settled.state, a))
            for a in settled.attempts
            if a is not main and a.ran != "none"
        ),
        story=settled.story,
        rolled=settled.state.rng_draws > 0,
    )


def _changes(state: GameState, attempt: RuleAttempt) -> tuple[str, ...]:
    return tuple(e.text for e in state.events[attempt.first_event : attempt.end_event])


def _checked(
    say: Phrases, conditions: Sequence[RuleCondition], attempt: RuleAttempt
) -> tuple[CheckedCondition, ...]:
    return tuple(_check(say, condition, attempt) for condition in conditions)


def _check(say: Phrases, condition: RuleCondition, attempt: RuleAttempt) -> CheckedCondition:
    text = say.condition_head(condition)
    bare = condition
    while isinstance(bare, RuleNot):
        bare = bare.condition
    grouped = isinstance(bare, (RuleAnyOf, RuleAllOf))
    return CheckedCondition(
        text=text[:1].upper() + text[1:],
        found="" if grouped else _found(say.campaign, say.rules, bare, attempt),
        holds=rule_holds(condition, attempt.before, say.rules, attempt.actor),
        inner=_checked(say, bare.of, attempt) if isinstance(bare, (RuleAnyOf, RuleAllOf)) else (),
    )


def _found(
    campaign: Campaign, rules: RuleSystem, condition: RuleCondition, attempt: RuleAttempt
) -> str:
    """Como a mesa estava quando a regra olhou, no que esta condição pergunta."""
    state = attempt.before
    holds = rule_holds(condition, state, rules, attempt.actor)
    if isinstance(condition, AtLocation):
        here = state.current_location_id
        return "está em " + next((p.name for p in campaign.locations if p.id == here), here)
    if isinstance(condition, NpcDown):
        return "está caído" if holds else "está de pé"
    if isinstance(condition, NpcHostile):
        if state.npcs[condition.npc_id].hp == 0:
            return "está caído"
        return "está hostil" if holds else "não está hostil"
    if isinstance(condition, FactRevealed):
        return "já foi revelado" if holds else "está oculto"
    if isinstance(condition, (BeatActive, BeatDone, BeatFailed)):
        return _BEAT_STATUS[state.beats[condition.beat_id]]
    if isinstance(condition, TurnAtLeast):
        return f"está no turno {state.turn}"
    if isinstance(condition, CheckPassed):
        return "alguém passou" if holds else "ninguém passou"
    if isinstance(condition, RuleCarriesItem):
        if _of_an_npc(condition.who, attempt):
            return "NPC não carrega itens"
        return "alguém carrega" if holds else "ninguém carrega"
    if isinstance(condition, (RuleAttributeAtLeast, RuleAttributeAtMost)):
        if _of_an_npc(condition.who, attempt):
            return "o atributo de um NPC não conta"
        return f"está em {state.characters[SAMPLE_ID].attributes[condition.attribute]}"
    if isinstance(condition, (RuleResourceAtLeast, RuleResourceAtMost)):
        return _resource_found(condition, attempt)
    return ""


def _of_an_npc(who: str, attempt: RuleAttempt) -> bool:
    return who == "actor" and attempt.actor is not None and attempt.actor[0] == "npc"


def _resource_found(
    condition: RuleResourceAtLeast | RuleResourceAtMost, attempt: RuleAttempt
) -> str:
    who = SAMPLE
    if condition.who == "npc":
        who = ("npc", condition.npc_id or "")
    elif condition.who == "actor":
        if attempt.actor is None:
            return "não há com quem"
        who = attempt.actor
    return f"está em {holder(attempt.before, who).resources[condition.resource]}"
