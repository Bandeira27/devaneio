"""Dar ou tirar um item do inventário de um personagem (NPC não tem inventário).

Tirar o que o personagem não tem não muda nada: o estado volta igual, sem evento, e o texto diz
por quê (uma regra que tira a tocha de quem já não a tem não trava a cascata).
"""

from __future__ import annotations

from dataclasses import dataclass

from devaneio.schema import Event, GameState
from devaneio.schema.common import MAX_ITEM

from .errors import EngineError


@dataclass(frozen=True)
class InventoryResult:
    """O novo estado depois de mexer no inventário, e se algo mudou."""

    state: GameState
    character_id: str
    item: str
    changed: bool
    text: str


def give_item(state: GameState, *, character_id: str, item: str) -> InventoryResult:
    """Põe um item no inventário (repetido vale: duas tochas são duas)."""
    name, item = _check(state, character_id, item)
    text = f"{name} recebe {item}"
    new_state = state.model_copy(deep=True)
    new_state.characters[character_id].inventory.append(item)
    new_state.events.append(_event(state, "item_gained", text, character_id, item))
    return InventoryResult(new_state, character_id, item, True, text)


def take_item(state: GameState, *, character_id: str, item: str) -> InventoryResult:
    """Tira um item do inventário (um só, se houver repetidos)."""
    name, item = _check(state, character_id, item)
    if item not in state.characters[character_id].inventory:
        return InventoryResult(
            state, character_id, item, False, f"{name} não tem {item}; nada muda"
        )
    text = f"{name} perde {item}"
    new_state = state.model_copy(deep=True)
    new_state.characters[character_id].inventory.remove(item)
    new_state.events.append(_event(state, "item_lost", text, character_id, item))
    return InventoryResult(new_state, character_id, item, True, text)


def _check(state: GameState, character_id: str, item: str) -> tuple[str, str]:
    character = state.characters.get(character_id)
    if character is None:
        raise EngineError(f"personagem '{character_id}' não está no estado")
    item = item.strip()
    if not item or len(item) > MAX_ITEM:
        raise EngineError(f"o item precisa ter de 1 a {MAX_ITEM} caracteres")
    return character.name, item


def _event(state: GameState, kind: str, text: str, character_id: str, item: str) -> Event:
    return Event(
        turn=state.turn,
        kind=kind,
        text=text,
        data={"target_kind": "character", "target_id": character_id, "item": item},
    )
