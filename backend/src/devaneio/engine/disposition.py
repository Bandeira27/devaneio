"""Mudar a disposição de um NPC para com o grupo (abaixo de ``dispositions.hostile_below``, ataca).

A disposição é número do anfitrião: o evento ``disposition_changed`` traz antes e depois, e o
servidor não o mostra a jogadores (eles só veem se o NPC está hostil, pela visão do estado).
"""

from __future__ import annotations

from dataclasses import dataclass

from devaneio.schema import Campaign, Event, GameState

from .errors import EngineError
from .lookup import combatant, npc_locations


@dataclass(frozen=True)
class DispositionResult:
    """O novo estado depois de mudar a disposição, com o valor de antes e o de depois."""

    state: GameState
    npc_id: str
    before: int
    after: int
    text: str


def change_disposition(
    state: GameState, campaign: Campaign, *, npc_id: str, by: int
) -> DispositionResult:
    """Soma ``by`` (negativo piora) à disposição do NPC. NPC morto não muda de ideia."""
    if by == 0:
        raise EngineError("a mudança precisa ser diferente de zero")
    name = combatant(state, campaign, "npc", npc_id)[0]
    npc = state.npcs[npc_id]
    if not npc.alive:
        raise EngineError(f"npc '{npc_id}' está morto")
    before, after = npc.disposition, npc.disposition + by
    text = f"Disposição de {name}: {before} → {after} ({by:+d})"
    new_state = state.model_copy(deep=True)
    new_state.npcs[npc_id].disposition = after
    new_state.events.append(
        Event(
            turn=state.turn,
            kind="disposition_changed",
            text=text,
            data={
                "target_kind": "npc",
                "target_id": npc_id,
                "npc_locations": npc_locations(state, ("npc", npc_id)),
                "before": before,
                "after": after,
                "delta": by,
            },
        )
    )
    return DispositionResult(new_state, npc_id, before, after, text)
