"""Rodar o "então" de uma regra que já disparou: os efeitos e os testes dela, em ordem.

Puro como o resto do motor. Um teste (``RuleCheck``) rola para cada um que testa, um de cada vez, e roda logo o ramo que
o resultado escolhe; dentro do ramo, o ``actor`` é quem testou. Quem está fora de combate não testa (salvo se o sistema
deixa, ``combat.fallen_can_act``) e é pulado com os dois ramos, como um efeito que não se aplica. Quem decide se a regra
dispara é ``rule_runner.py``.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace

from devaneio.rules import RuleSystem
from devaneio.schema import Campaign, GameState, RuleCheck, RuleStep

from .checks import CheckResult, npc_check, resolve_check
from .conditions import PASSED
from .effects import EarlyBeat, Who, apply_effect_lean
from .errors import EngineError


def run_steps(
    steps: Sequence[RuleStep],
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    actor: Who | None,
    *,
    early: EarlyBeat,
    room: int,
) -> tuple[GameState, list[str]]:
    """O estado depois dos passos e os textos deles.

    Para assim que os passos gerarem mais de ``room`` eventos: quem chama vê que passou e aciona a trava.
    """
    start = len(state.events)
    texts: list[str] = []
    for step in steps:
        if isinstance(step, RuleCheck):
            for who in _testers(step, state, actor):
                tested = _test(step, state, campaign, rules, who)
                if tested is None:
                    continue
                state = tested.state
                texts.append(tested.text)
                branch = step.on_pass if tested.outcome.value in PASSED else step.on_fail
                left = room - (len(state.events) - start)
                state, more = run_steps(branch, state, campaign, rules, who, early=early, room=left)
                texts += more
                if len(state.events) - start > room:
                    return state, texts
        else:
            state, more = apply_effect_lean(step, state, campaign, rules, actor, early=early)
            texts += more
        if len(state.events) - start > room:
            break
    return state, texts


def _testers(step: RuleCheck, state: GameState, actor: Who | None) -> list[Who]:
    if step.target == "each_character":
        return [("character", c) for c in state.characters]
    return [actor] if actor is not None else []


def _test(
    step: RuleCheck, state: GameState, campaign: Campaign, rules: RuleSystem, who: Who
) -> CheckResult | None:
    """O teste de ``who``, ou ``None`` se ele não pode testar. O log antigo volta sem cópia, como em ``effects.py``."""
    kind, who_id = who
    lean = state.model_copy(update={"events": []})
    try:
        if kind == "npc":
            npc = state.npcs.get(who_id)
            if npc is None or not npc.alive:
                return None
            result = npc_check(
                lean,
                campaign,
                rules,
                npc_id=who_id,
                skill_id=step.skill,
                difficulty_id=step.difficulty,
            )
        else:
            character = state.characters.get(who_id)
            if character is None or (character.hp <= 0 and not rules.combat.fallen_can_act):
                return None
            result = resolve_check(
                lean, rules, character_id=who_id, skill_id=step.skill, difficulty_id=step.difficulty
            )
    except EngineError:  # a carga confere; partida salva com conteúdo trocado pula
        return None
    whole = result.state.model_copy(update={"events": [*state.events, *result.state.events]})
    return replace(result, state=whole)
