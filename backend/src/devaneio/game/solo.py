"""O turno da partida solo: fecha sozinho quando todos já fizeram a ação principal.

A mesa em grupo guarda quem agiu em ``TableMeta.acted``; o terminal não tem mesa, então quem o
orquestra (o laço do CLI) guarda o mesmo mapa (personagem → turno em que agiu) e pergunta aqui
quem gastou a ação e quando o turno acaba. Sem isso o diretor só agiria no ``fim`` digitado.
"""

from __future__ import annotations

from collections.abc import Mapping

from devaneio.schema import Campaign

from .commands import GameOverError, execute, parse_line, resolve_actor
from .commands.use import find_action
from .session import Session

# Gastam a ação principal do personagem no turno. ``ir`` move o grupo todo e ``atacar`` aceita personagem alheio.
ACTION_COMMANDS = frozenset({"testar", "atacar", "ir"})


def talk_costs_action(campaign: Campaign, args: list[str]) -> bool:
    """O ``falar <npc> <tópico>`` é num tópico que o autor marcou como gasto de ação? A listagem (sem tópico) nunca."""
    npc = next((n for n in campaign.npcs if args and n.id == args[0]), None)
    topics = npc.talk.topics if npc is not None and npc.talk is not None else []
    return len(args) == 2 and any(t.id == args[1] and t.costs_action for t in topics)


def spent_action(session: Session, line: str, *, actor: str | None = None) -> str | None:
    """O personagem que gastou a ação principal com a linha, ou ``None`` se ela não gasta.

    ``actor`` é quem age quando a linha não tem o prefixo ``id:``; sem ele vale o único personagem da
    partida (``CommandError`` se há vários e a linha gasta a ação sem dizer quem).
    """
    if not line.strip():
        return None
    named, name, args = parse_line(line)
    if name == "usar":
        action = find_action(session, args[0]) if args else None
        if action is None or action.role != "action":
            return None
    elif name not in ACTION_COMMANDS and not (
        name == "falar" and talk_costs_action(session.campaign, args)
    ):
        return None
    return resolve_actor(session, named or actor).id


def close_turn_if_all_acted(session: Session, acted: Mapping[str, int]) -> tuple[Session, str]:
    """Fecha o turno (``fim``: o diretor age e o turno vira) se todo personagem de pé já agiu nele.

    ``acted`` é personagem → turno em que fez a ação principal; um turno antigo não conta. Sem
    personagem de pé não há quem esperar, e a partida acabada não fecha turno. Devolve a sessão e
    o texto do fim do turno (vazio se nada fechou).
    """
    state = session.state
    standing = [c.id for c in state.characters.values() if c.hp > 0]
    if not standing or any(acted.get(who) != state.turn for who in standing):
        return session, ""
    try:
        return execute(session, "fim")
    except GameOverError:
        return session, ""
