"""Depois de um comando, a história se acomoda: regras, marcos e fatos, até nada mais mudar.

É ``execute`` quem chama (decisão 9 do desenho da linguagem): o motor só oferece o interpretador
(``apply_rules``) e as passadas de marcos e fatos; aqui se decide a ordem. Regras veem os eventos do
comando e também os que os marcos e fatos geram, numa só trava por ação (``RuleBudget``).
"""

from __future__ import annotations

from devaneio.engine import RuleBudget, advance_beats, apply_rules, reveal_facts
from devaneio.schema import GameState

from ..session import Session


def settle(
    session: Session, state: GameState, *, since: int, story: bool, spent_events: int = 0
) -> tuple[GameState, list[str]]:
    """O estado depois de regras, marcos e fatos, a partir dos eventos do log desde ``since``.

    ``story`` diz se marcos e fatos correm mesmo sem regra ter mudado nada: no ``fim`` não correm (o
    diretor já fez a passada dele e o turno virou), salvo se uma regra mudar o estado. Assim uma
    campanha sem regras joga exatamente como antes. ``spent_events`` é o que a própria ação já gerou de eventos e
    conta no orçamento das regras.
    """
    budget = RuleBudget(events=spent_events)
    texts: list[str] = []
    cursor = since
    while True:
        before_rules = len(state.events)
        run = apply_rules(state, session.campaign, session.rules, since=cursor, budget=budget)
        state, budget = run.state, run.budget
        texts += run.texts
        ruled = len(state.events) > before_rules
        if budget.limited or not (story or ruled):
            return state, texts
        before_story = len(state.events)
        state, beat_texts = advance_beats(state, session.campaign)
        state, reveal_texts = reveal_facts(state, session.campaign)
        texts += [*beat_texts, *reveal_texts]
        if len(state.events) == before_story:
            return state, texts
        # As regras já viram tudo até aqui (a cascata delas inclusive); falta o que marcos e fatos geraram.
        cursor = before_story
        story = True
