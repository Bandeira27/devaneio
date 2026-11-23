"""Condições declarativas: avaliadas sobre o estado, sem efeito colateral."""

from __future__ import annotations

from devaneio.rules import CheckOutcome
from devaneio.schema import (
    AllOf,
    AnyOf,
    AtLocation,
    BeatDone,
    BeatStatus,
    CheckPassed,
    Condition,
    GameState,
    Not,
    NpcDown,
    ResourceAtLeast,
    ResourceAtMost,
    RuleAllOf,
    RuleAnyOf,
    RuleCondition,
    RuleNot,
    RuleResourceAtLeast,
    RuleResourceAtMost,
    TurnAtLeast,
)

from .errors import EngineError

# Os graus em que um teste conta como passado (acerto, condição ``check_passed``).
HIT = (CheckOutcome.SUCCESS, CheckOutcome.CRITICAL_SUCCESS)
PASSED = frozenset(o.value for o in HIT)


def holds(condition: Condition, state: GameState) -> bool:
    """Uma condição declarativa vale neste estado?"""
    if isinstance(condition, AtLocation):
        return state.current_location_id == condition.location_id
    if isinstance(condition, NpcDown):
        npc = state.npcs.get(condition.npc_id)
        return npc is not None and (not npc.alive or npc.hp == 0)
    if isinstance(condition, BeatDone):
        return state.beats.get(condition.beat_id) is BeatStatus.DONE
    if isinstance(condition, TurnAtLeast):
        return state.turn >= condition.turn
    if isinstance(condition, CheckPassed):
        return _check_passed(condition, state)
    if isinstance(condition, (ResourceAtLeast, ResourceAtMost)):
        return _resource_holds(condition, state)
    if isinstance(condition, AnyOf):
        return any(holds(c, state) for c in condition.of)
    if isinstance(condition, AllOf):
        return all(holds(c, state) for c in condition.of)
    if isinstance(condition, Not):
        return not holds(condition.condition, state)
    raise EngineError(f"condição desconhecida: {condition!r}")


def _resource_holds(
    condition: ResourceAtLeast | ResourceAtMost | RuleResourceAtLeast | RuleResourceAtMost,
    state: GameState,
) -> bool:
    """O recurso de quem ``who`` aponta passa no limite.

    ``every_character`` sem personagem nenhum não vale (senão um marco dispararia na mesa vazia);
    quem não tem o recurso não passa.
    """
    if condition.who == "npc":
        npc = state.npcs.get(condition.npc_id or "")
        return npc is not None and _passes(condition, npc.resources)
    holders = [c.resources for c in state.characters.values()]
    if condition.who == "any_character":
        return any(_passes(condition, r) for r in holders)
    return bool(holders) and all(_passes(condition, r) for r in holders)


def _passes(
    condition: ResourceAtLeast | ResourceAtMost | RuleResourceAtLeast | RuleResourceAtMost,
    values: dict[str, int],
) -> bool:
    """Os recursos de alguém passam no limite da condição (quem não tem o recurso não passa)."""
    value = values.get(condition.resource)
    if value is None:
        return False
    if isinstance(condition, (ResourceAtLeast, RuleResourceAtLeast)):
        return value >= condition.value
    return value <= condition.value


def _check_passed(condition: CheckPassed, state: GameState) -> bool:
    """Algum teste de personagem passou na habilidade (e, se a condição pede, no local).

    O local do teste sai do próprio log: o grupo está onde o último ``move`` o deixou, e antes de
    qualquer ``move`` está onde o primeiro saiu (ou onde está agora, se nunca se moveu).
    """
    moves = [e for e in state.events if e.kind == "move"]
    here = moves[0].data.get("from_location_id") if moves else state.current_location_id
    for event in state.events:
        if event.kind == "move":
            here = event.data.get("to_location_id")
        elif (
            event.kind == "check"
            and event.data.get("actor_kind") == "character"
            and event.data.get("skill_id") == condition.skill_id
            and event.data.get("outcome") in PASSED
            and (condition.location_id is None or here == condition.location_id)
        ):
            return True
    return False


def rule_holds(condition: RuleCondition, state: GameState, actor: tuple[str, str] | None) -> bool:
    """Uma condição de regra vale, com ``actor`` = ``(tipo, id)`` de quem o evento afeta.

    Só resolve o que é de regra (os combinadores dela e ``who: actor``); o resto delega a ``holds``
    e ``_passes``, para não haver dois avaliadores. Sem actor, a condição de actor não vale.
    """
    if isinstance(condition, RuleAnyOf):
        return any(rule_holds(c, state, actor) for c in condition.of)
    if isinstance(condition, RuleAllOf):
        return all(rule_holds(c, state, actor) for c in condition.of)
    if isinstance(condition, RuleNot):
        return not rule_holds(condition.condition, state, actor)
    if isinstance(condition, (RuleResourceAtLeast, RuleResourceAtMost)):
        if condition.who != "actor":
            return _resource_holds(condition, state)
        if actor is None:
            return False
        kind, who_id = actor
        holder = state.characters.get(who_id) if kind == "character" else state.npcs.get(who_id)
        return holder is not None and _passes(condition, holder.resources)
    return holds(condition, state)
