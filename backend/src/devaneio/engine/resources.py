"""Mudar ou definir o valor de um recurso (estresse, mana, moedas) de um personagem ou NPC.

O valor fica sempre nos limites do recurso. ``change_resource`` soma e para no limite;
``set_resource`` recusa valor fora dele. Quando nada muda (já no limite, ou ``set`` no valor
atual), não há evento: o estado volta igual e o texto diz por quê.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from devaneio.rules import RuleSystem, declared_resources
from devaneio.schema import Campaign, Event, GameState, Resource

from .damage import TargetKind
from .errors import EngineError
from .lookup import combatant, npc_locations

Mode = Literal["change", "set"]


@dataclass(frozen=True)
class ResourceResult:
    """O novo estado depois de mexer num recurso, com o valor de antes e o de depois."""

    state: GameState
    target_kind: TargetKind
    target_id: str
    resource_id: str
    before: int
    after: int
    text: str


def change_resource(
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    *,
    target_kind: TargetKind,
    target_id: str,
    resource_id: str,
    by: int,
) -> ResourceResult:
    """Soma ``by`` (negativo subtrai) ao recurso e para no mínimo ou no máximo dele."""
    if by == 0:
        raise EngineError("a mudança precisa ser diferente de zero")
    target = _target(
        state,
        campaign,
        rules,
        target_kind=target_kind,
        target_id=target_id,
        resource_id=resource_id,
    )
    after = min(target.resource.max, max(target.resource.min, target.before + by))
    return _apply(state, target, after, "change")


def set_resource(
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    *,
    target_kind: TargetKind,
    target_id: str,
    resource_id: str,
    value: int,
) -> ResourceResult:
    """Define o recurso em ``value``, que precisa estar nos limites dele."""
    target = _target(
        state,
        campaign,
        rules,
        target_kind=target_kind,
        target_id=target_id,
        resource_id=resource_id,
    )
    resource = target.resource
    if not resource.min <= value <= resource.max:
        raise EngineError(
            f"{resource.name} vai de {resource.min} a {resource.max}; {value} está fora"
        )
    return _apply(state, target, value, "set")


@dataclass(frozen=True)
class _Target:
    kind: TargetKind
    id: str
    name: str
    resource: Resource
    before: int


def _target(
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    *,
    target_kind: TargetKind,
    target_id: str,
    resource_id: str,
) -> _Target:
    name = combatant(state, campaign, target_kind, target_id)[0]  # alvo existe (ou EngineError)
    resource = next((r for r in declared_resources(rules, campaign) if r.id == resource_id), None)
    if resource is None:
        raise EngineError(f"recurso '{resource_id}' não existe")
    if target_kind == "npc" and not state.npcs[target_id].alive:
        raise EngineError(f"npc '{target_id}' está morto")
    holder = state.characters[target_id] if target_kind == "character" else state.npcs[target_id]
    return _Target(target_kind, target_id, name, resource, holder.resources[resource_id])


def _apply(state: GameState, target: _Target, after: int, mode: Mode) -> ResourceResult:
    resource, before, name = target.resource, target.before, target.name
    target_kind, target_id = target.kind, target.id
    if after == before:
        edge = "máximo" if after == resource.max else "mínimo" if after == resource.min else ""
        why = f" ({edge})" if edge else ""
        text = f"{resource.name} de {name} já está em {after}{why}; nada muda"
        return ResourceResult(state, target_kind, target_id, resource.id, before, after, text)

    delta = after - before
    text = f"{resource.name} de {name}: {before} → {after} ({delta:+d})"
    new_state = state.model_copy(deep=True)
    if target_kind == "character":
        new_state.characters[target_id].resources[resource.id] = after
    else:
        new_state.npcs[target_id].resources[resource.id] = after
    new_state.events.append(
        Event(
            turn=state.turn,
            kind="resource_changed",
            text=text,
            data={
                "target_kind": target_kind,
                "target_id": target_id,
                "npc_locations": npc_locations(state, (target_kind, target_id)),
                "resource_id": resource.id,
                "before": before,
                "after": after,
                "delta": delta,
                "mode": mode,
            },
        )
    )
    return ResourceResult(new_state, target_kind, target_id, resource.id, before, after, text)
