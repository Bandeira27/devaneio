"""O histórico de conversa com um NPC, lido dos eventos ``talk`` (não há estado próprio)."""

from __future__ import annotations

from devaneio.schema import GameState, StrictModel


class Exchange(StrictModel):
    """Uma troca: o que um personagem disse (o rótulo do tópico) e o que o NPC respondeu."""

    turn: int
    character_id: str
    topic_id: str
    said: str
    reply: str
    scene: str = ""  # a falha do tópico, em narração do autor; vazia onde o NPC falou
    passed: bool


def conversation(
    state: GameState,
    npc_id: str,
    *,
    character_id: str | None = None,
    limit: int | None = None,
) -> list[Exchange]:
    """As trocas com o NPC, da mais antiga à mais nova; ``limit`` guarda só as últimas.

    ``character_id`` restringe a um personagem. A conversa é pública ao grupo, então sem ele
    vêm as de todos.
    """
    found = [
        Exchange(
            turn=event.turn,
            character_id=str(event.data.get("actor_id", "")),
            topic_id=str(event.data.get("topic_id", "")),
            said=str(event.data.get("said", "")),
            reply=str(event.data.get("reply", "")),
            scene=str(event.data.get("scene", "")),
            passed=event.data.get("passed") is True,
        )
        for event in state.events
        if event.kind == "talk"
        and event.data.get("npc_id") == npc_id
        and (character_id is None or event.data.get("actor_id") == character_id)
    ]
    return found if limit is None else found[len(found) - limit :] if limit else []
