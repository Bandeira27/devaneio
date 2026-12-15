"""Aplicar um efeito (``Effect``) a um estado: o que as regras e as ações próprias do autor têm em comum.

Cada efeito delega a uma ação pura que já existe (``apply_damage``, ``change_resource``...) em cada alvo e
devolve o estado novo e os textos. O que não se aplica num alvo é pulado sem parar os outros. Quem decide
quando e com que alvo aplicar é ``rule_runner.py`` (eventos) ou ``custom_action.py`` (comando).
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Protocol

from devaneio.rng import Rng
from devaneio.rules import ExpressionError, RuleSystem, declared_resources, evaluate, parse
from devaneio.schema import (
    BeatEffect,
    BeatStatus,
    Campaign,
    ChangeDisposition,
    ChangeResource,
    DamageEffect,
    Effect,
    GameState,
    HealEffect,
    ItemEffect,
    RevealFact,
    SetResource,
    effect_formula,
)

from .attributes import formula_values
from .beats import activate_beat, complete_beat, fail_beat
from .damage import TargetKind, apply_damage
from .disposition import change_disposition
from .errors import EngineError
from .heal import heal
from .inventory import give_item, take_item
from .lookup import npc_ids_at
from .resources import change_resource, set_resource
from .reveal import reveal_fact

_BEAT_ACTIONS = {
    "activate_beat": activate_beat,
    "complete_beat": complete_beat,
    "fail_beat": fail_beat,
}

# Quem: ``(tipo, id)`` de um personagem ou NPC.
Who = tuple[TargetKind, str]

# O que fazer com um efeito de marco que veio cedo demais (o marco ainda pendente): devolve o estado e os textos.
EarlyBeat = Callable[[GameState, BeatEffect], tuple[GameState, list[str]]]


class _Outcome(Protocol):
    """O resultado de uma ação do motor: o estado novo e a linha mecânica."""

    @property
    def state(self) -> GameState: ...

    @property
    def text(self) -> str: ...


def _targets(effect: Effect, state: GameState, actor: Who | None, param: Who | None) -> list[Who]:
    """Em quem o efeito age, na ordem do estado; vazio quando não há em quem agir."""
    if isinstance(effect, (RevealFact, BeatEffect)):
        return []  # agem no mundo, não em alguém
    if effect.target == "actor":
        return [actor] if actor is not None else []
    if effect.target == "param":
        return [param] if param is not None else []
    if effect.target == "each_character":
        return [("character", c) for c in state.characters]
    if effect.target == "npc":
        return [("npc", effect.npc_id or "")]
    if effect.target == "npcs_here":
        here = npc_ids_at(state, state.current_location_id)
        return [("npc", n) for n in state.npcs if n in here and state.npcs[n].alive]
    return []


def apply_effect_lean(
    effect: Effect,
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    actor: Who | None,
    *,
    param: Who | None = None,
    early: EarlyBeat | None = None,
) -> tuple[GameState, list[str]]:
    """``_apply`` sem copiar o log a cada efeito.

    As ações só acrescentam ao log, nunca o leem; as condições, que leem (``check_passed``), são
    avaliadas antes, sobre o estado inteiro. O efeito roda sobre o estado sem o log antigo e o log
    volta depois, sem cópia: o resultado é o mesmo, e o custo não cresce com a história da partida.
    """
    lean = state.model_copy(update={"events": []})
    after, texts = apply_effect(effect, lean, campaign, rules, actor, param=param, early=early)
    if after is lean:
        return state, texts
    return after.model_copy(update={"events": [*state.events, *after.events]}), texts


def apply_effect(
    effect: Effect,
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    actor: Who | None,
    *,
    param: Who | None = None,
    early: EarlyBeat | None = None,
) -> tuple[GameState, list[str]]:
    """Um efeito, em cada alvo; o que não se aplica num alvo é pulado sem parar os outros."""
    if isinstance(effect, RevealFact):
        return _try(state, lambda: reveal_fact(state, campaign, fact_id=effect.fact_id))
    if isinstance(effect, BeatEffect):
        action = _BEAT_ACTIONS[effect.effect]
        after, beat_texts = _try(state, lambda: action(state, campaign, beat_id=effect.beat_id))
        if after is state and state.beats.get(effect.beat_id) is BeatStatus.PENDING:
            return early(state, effect) if early is not None else (state, [])
        return after, beat_texts
    texts: list[str] = []
    for target in _targets(effect, state, actor, param):
        state, more = _apply_to(effect, state, campaign, rules, target)
        texts += more
    return state, texts


def _apply_to(
    effect: Effect,
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    target: Who,
) -> tuple[GameState, list[str]]:
    """Um efeito num alvo; as fórmulas usam os números do alvo e o ``Rng`` do estado."""
    target_kind, who = target
    if isinstance(effect, ItemEffect):
        if target_kind != "character":
            return state, []  # NPC não tem inventário
        action = give_item if effect.effect == "give_item" else take_item
        return _try(state, lambda: action(state, character_id=who, item=effect.item))
    formula = effect_formula(effect)
    if formula is None:
        return state, []
    rolled = _roll(formula, state, target_kind, who)
    if rolled is None:
        return state, []
    value, state = rolled
    if isinstance(effect, ChangeResource):
        return _try(
            state,
            lambda: change_resource(
                state,
                campaign,
                rules,
                target_kind=target_kind,
                target_id=who,
                resource_id=effect.resource,
                by=value,
            ),
        )
    if isinstance(effect, SetResource):
        resource = next(
            (r for r in declared_resources(rules, campaign) if r.id == effect.resource), None
        )
        if resource is None:  # a carga confere; partida salva com conteúdo trocado pula
            return state, []
        bounded = min(resource.max, max(resource.min, value))
        return _try(
            state,
            lambda: set_resource(
                state,
                campaign,
                rules,
                target_kind=target_kind,
                target_id=who,
                resource_id=effect.resource,
                value=bounded,
            ),
        )
    if isinstance(effect, DamageEffect):
        if value <= 0:  # zero ou menos não fere: nem evento, nem regra disparada por um dano nulo
            return state, []
        return _try(
            state,
            lambda: apply_damage(
                state,
                campaign,
                target_kind=target_kind,
                target_id=who,
                amount=value,
                source=effect.source,
            ),
        )
    if isinstance(effect, HealEffect):
        return _try(
            state,
            lambda: heal(
                state,
                campaign,
                target_kind=target_kind,
                target_id=who,
                amount=value,
                source=effect.source,
            ),
        )
    if isinstance(effect, ChangeDisposition) and target_kind == "npc":
        return _try(state, lambda: change_disposition(state, campaign, npc_id=who, by=value))
    return state, []


def _roll(
    formula: str, state: GameState, kind: TargetKind, who: str
) -> tuple[int, GameState] | None:
    """O valor da fórmula com os números do alvo; ``None`` se o alvo não existe ou falta um nome."""
    holder = state.characters.get(who) if kind == "character" else state.npcs.get(who)
    if holder is None:
        return None
    rng = Rng(state.rng_seed, state.rng_draws)
    try:
        total = evaluate(
            parse(formula), formula_values(holder.attributes, holder.resources), rng
        ).total
    except ExpressionError:
        return None
    return total, state.model_copy(update={"rng_draws": rng.draws})


def _try(state: GameState, action: Callable[[], _Outcome]) -> tuple[GameState, list[str]]:
    """Roda a ação; se ela recusa (``EngineError``), o efeito é pulado e o estado fica como estava."""
    try:
        result = action()
    except EngineError:
        return state, []
    if result.state is state:  # nada mudou (recurso no limite, item que não estava lá)
        return state, []
    return result.state, [result.text]
