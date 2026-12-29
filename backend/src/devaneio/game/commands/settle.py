"""Depois de um comando, a história se acomoda: regras, marcos e fatos, até nada mais mudar.

É ``execute`` quem chama (decisão 9 do desenho da linguagem): o motor só oferece o interpretador
(``apply_rules``) e as passadas de marcos e fatos; aqui se decide a ordem. Regras veem os eventos do
comando e também os que os marcos e fatos geram, numa só trava por ação (``RuleBudget``).
"""

from __future__ import annotations

from dataclasses import dataclass

from devaneio.engine import RuleAttempt, RuleBudget, advance_beats, apply_rules, reveal_facts
from devaneio.rules import RuleSystem
from devaneio.schema import Campaign, GameState

from ..session import Session


@dataclass(frozen=True)
class Settled:
    """O estado acomodado e os textos na ordem; ``story`` são só os dos marcos e fatos, e ``attempts`` o rastro das regras."""

    state: GameState
    texts: tuple[str, ...]
    story: tuple[str, ...]
    attempts: tuple[RuleAttempt, ...]


def settle(
    session: Session, state: GameState, *, since: int, story: bool, spent_events: int = 0
) -> tuple[GameState, list[str]]:
    """O estado da partida depois de regras, marcos e fatos, e os textos deles; ver ``settle_state``."""
    done = settle_state(
        state, session.campaign, session.rules, since=since, story=story, spent_events=spent_events
    )
    return done.state, list(done.texts)


def settle_state(
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    *,
    since: int,
    story: bool,
    spent_events: int = 0,
    trace: bool = False,
) -> Settled:
    """O estado depois de regras, marcos e fatos, a partir dos eventos do log desde ``since``.

    ``story`` diz se marcos e fatos correm mesmo sem regra ter mudado nada: no ``fim`` não correm (o
    diretor já fez a passada dele e o turno virou), salvo se uma regra mudar o estado. Assim uma
    campanha sem regras joga exatamente como antes. ``spent_events`` é o que a própria ação já gerou de eventos e
    conta no orçamento das regras. ``trace`` pede o rastro das regras, para explicar o que cada uma fez.
    """
    budget = RuleBudget(events=spent_events)
    texts: list[str] = []
    told: list[str] = []
    attempts: list[RuleAttempt] = []
    cursor = since
    while True:
        before_rules = len(state.events)
        run = apply_rules(state, campaign, rules, since=cursor, budget=budget, trace=trace)
        state, budget = run.state, run.budget
        texts += run.texts
        attempts += run.attempts
        ruled = len(state.events) > before_rules
        if budget.limited or not (story or ruled):
            break
        before_story = len(state.events)
        state, beat_texts = advance_beats(state, campaign, rules)
        state, reveal_texts = reveal_facts(state, campaign, rules)
        texts += [*beat_texts, *reveal_texts]
        told += [*beat_texts, *reveal_texts]
        if len(state.events) == before_story:
            break
        # As regras já viram tudo até aqui (a cascata delas inclusive); falta o que marcos e fatos geraram.
        cursor = before_story
        story = True
    return Settled(state, tuple(texts), tuple(told), tuple(attempts))
