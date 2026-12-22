"""O que o grupo já conheceu: os locais por onde passou e os NPCs que já viu."""

from __future__ import annotations

from devaneio.schema import Campaign, GameState

from .lookup import npc_ids_at


def note_known(state: GameState) -> GameState:
    """O estado lembrando do local atual e dos NPCs que estão nele, com o turno da primeira vez.

    Sem evento: o conhecido só muda quando a cena muda (criar o estado, mover o grupo), e quem a
    muda já emite o seu evento, que é o que faz a mesa reler o estado. Toda ação que mude a cena
    precisa chamar esta. NPC caído continua conhecido. Quem já era conhecido guarda o turno antigo.
    Não muta a entrada; sem novidade, devolve o mesmo estado.
    """
    here = state.current_location_id
    new_npcs = [n for n in sorted(npc_ids_at(state, here)) if n not in state.known_npcs]
    new_place = here not in state.known_locations
    if not new_npcs and not new_place:
        return state
    new_state = state.model_copy(deep=True)
    if new_place:
        new_state.known_locations[here] = state.turn
    for npc_id in new_npcs:
        new_state.known_npcs[npc_id] = state.turn
    return new_state


def reachable_location_ids(state: GameState, campaign: Campaign) -> frozenset[str]:
    """Os locais de que o grupo sabe: os já visitados, o atual e os que o atual mostra como saída."""
    here = state.current_location_id
    exits = next((loc.connections for loc in campaign.locations if loc.id == here), [])
    return frozenset(state.known_locations) | {here, *exits}


def known_npc_ids(state: GameState) -> frozenset[str]:
    """Os NPCs que o grupo conhece: os já vistos mais os que estão no local atual."""
    return frozenset(state.known_npcs) | npc_ids_at(state, state.current_location_id)
