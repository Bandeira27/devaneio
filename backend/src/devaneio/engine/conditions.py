"""Condições declarativas: avaliadas sobre o estado, sem efeito colateral."""

from __future__ import annotations

from devaneio.rules import CheckOutcome, RuleSystem
from devaneio.schema import (
    AllOf,
    AnyOf,
    AtLocation,
    AttributeAtLeast,
    AttributeAtMost,
    BeatActive,
    BeatDone,
    BeatFailed,
    BeatStatus,
    CarriesItem,
    Character,
    CheckPassed,
    Condition,
    FactRevealed,
    GameState,
    Not,
    NpcDown,
    NpcHostile,
    ResourceAtLeast,
    ResourceAtMost,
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

from .errors import EngineError
from .movement import starting_location

# Os graus em que um teste conta como passado (acerto, condição ``check_passed``).
HIT = (CheckOutcome.SUCCESS, CheckOutcome.CRITICAL_SUCCESS)
PASSED = frozenset(o.value for o in HIT)

# As que perguntam algo de personagens (só deles): o inventário e os atributos.
CharacterCondition = (
    CarriesItem
    | AttributeAtLeast
    | AttributeAtMost
    | RuleCarriesItem
    | RuleAttributeAtLeast
    | RuleAttributeAtMost
)
_BEAT_POINT = {
    BeatActive: BeatStatus.ACTIVE,
    BeatDone: BeatStatus.DONE,
    BeatFailed: BeatStatus.FAILED,
}


def holds(condition: Condition, state: GameState, rules: RuleSystem) -> bool:
    """Uma condição declarativa vale neste estado? Do sistema de regras vem o limiar de hostilidade."""
    if isinstance(condition, AtLocation):
        return state.current_location_id == condition.location_id
    if isinstance(condition, NpcDown):
        npc = state.npcs.get(condition.npc_id)
        return npc is not None and (not npc.alive or npc.hp == 0)
    if isinstance(condition, NpcHostile):
        return _hostile(condition.npc_id, state, rules)
    if isinstance(condition, (BeatActive, BeatDone, BeatFailed)):
        return state.beats.get(condition.beat_id) is _BEAT_POINT[type(condition)]
    if isinstance(condition, FactRevealed):
        return condition.fact_id in state.revealed_facts
    if isinstance(condition, TurnAtLeast):
        return state.turn >= condition.turn
    if isinstance(condition, CheckPassed):
        return _check_passed(condition, state)
    if isinstance(condition, (ResourceAtLeast, ResourceAtMost)):
        return _resource_holds(condition, state)
    if isinstance(condition, (CarriesItem, AttributeAtLeast, AttributeAtMost)):
        return _characters_pass(condition, state)
    if isinstance(condition, AnyOf):
        return any(holds(c, state, rules) for c in condition.of)
    if isinstance(condition, AllOf):
        return all(holds(c, state, rules) for c in condition.of)
    if isinstance(condition, Not):
        return not holds(condition.condition, state, rules)
    raise EngineError(f"condição desconhecida: {condition!r}")


def _hostile(npc_id: str, state: GameState, rules: RuleSystem) -> bool:
    """O NPC está de pé e com humor abaixo do limiar: o mesmo que os jogadores veem na mesa."""
    npc = state.npcs.get(npc_id)
    if npc is None or not npc.alive or npc.hp == 0:
        return False
    return npc.disposition < rules.dispositions.hostile_below


def _characters_pass(condition: CharacterCondition, state: GameState) -> bool:
    """Algum personagem, ou todos (e só com ao menos um), tem o que a condição pede."""
    passing = [_has(condition, c) for c in state.characters.values()]
    if condition.who == "any_character":
        return any(passing)
    return bool(passing) and all(passing)


def _has(condition: CharacterCondition, character: Character) -> bool:
    if isinstance(condition, (CarriesItem, RuleCarriesItem)):
        return condition.item in character.inventory
    value = character.attributes.get(condition.attribute)
    if value is None:
        return False
    if isinstance(condition, (AttributeAtLeast, RuleAttributeAtLeast)):
        return value >= condition.value
    return value <= condition.value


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
    here = starting_location(state)
    for event in state.events:
        if event.kind == "move":
            here = str(event.data["to_location_id"])
        elif (
            event.kind == "check"
            and event.data.get("actor_kind") == "character"
            and event.data.get("skill_id") == condition.skill_id
            and event.data.get("outcome") in PASSED
            and (condition.location_id is None or here == condition.location_id)
        ):
            return True
    return False


def rule_holds(
    condition: RuleCondition, state: GameState, rules: RuleSystem, actor: tuple[str, str] | None
) -> bool:
    """Uma condição de regra vale, com ``actor`` = ``(tipo, id)`` de quem o evento afeta.

    Só resolve o que é de regra (os combinadores dela e ``who: actor``); o resto delega a ``holds``
    e ``_passes``, para não haver dois avaliadores. Sem actor, a condição de actor não vale.
    """
    if isinstance(condition, RuleAnyOf):
        return any(rule_holds(c, state, rules, actor) for c in condition.of)
    if isinstance(condition, RuleAllOf):
        return all(rule_holds(c, state, rules, actor) for c in condition.of)
    if isinstance(condition, RuleNot):
        return not rule_holds(condition.condition, state, rules, actor)
    if isinstance(condition, (RuleResourceAtLeast, RuleResourceAtMost)):
        if condition.who != "actor":
            return _resource_holds(condition, state)
        if actor is None:
            return False
        kind, who_id = actor
        holder = state.characters.get(who_id) if kind == "character" else state.npcs.get(who_id)
        return holder is not None and _passes(condition, holder.resources)
    if isinstance(condition, (RuleCarriesItem, RuleAttributeAtLeast, RuleAttributeAtMost)):
        if condition.who != "actor":
            return _characters_pass(condition, state)
        if actor is None or actor[0] != "character":
            return False  # NPC não tem inventário, e os atributos dele os jogadores não veem
        character = state.characters.get(actor[1])
        return character is not None and _has(condition, character)
    return holds(condition, state, rules)
