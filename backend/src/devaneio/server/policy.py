"""Política da mesa: quem pode dar qual comando e quando o turno termina sozinho.

Só decide; não executa nada. O motor não conhece jogadores: tudo aqui vive acima de
``game``. Os conjuntos particionam exatamente ``game.COMMANDS`` (um teste confere), então
comando novo no jogo precisa de um papel antes de chegar a uma mesa.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Literal

from devaneio.game import ACTION_COMMANDS, READ_ONLY, Phase, Role, TableMeta
from devaneio.schema import Action, GameState

Kind = Literal["read", "join", "action", "talk", "host"]
# Mexer na ficha e no inventário do próprio personagem: não é comando, mas a fase da mesa o trata como `join`.
PERSONAL = "personal"
# O que o texto livre ao mestre de IA é para a fase da mesa (ele gasta a ação principal, como `action`).
SAY_KIND = "say"

# Só o anfitrião: `marcos` e `fatos` listam o que ainda é segredo, e `log` inclui NPC escondido.
HOST_ONLY = frozenset(
    {
        "descansar",
        "fim",
        "ferir",
        "curar",
        "mudar",
        "definir",
        "marco",
        "marcos",
        "fatos",
        "revelar",
        "log",
    }
)
PLAYER_READ = frozenset(READ_ONLY) - {"marcos", "fatos", "log"}
JOIN = frozenset({"entrar"})
# Gastam a ação principal do personagem no turno (a mesma lista do terminal, em ``game``).
ACTIONS = ACTION_COMMANDS
# Cada ação própria tem o papel que o autor deu a ela; sem ela, `usar` não é de jogador.
USE = "usar"
# Conversar muda a partida, mas não gasta a ação principal nem segura o fim do turno.
TALK = frozenset({"falar"})


def classify(name: str, args: Sequence[str] = (), actions: Sequence[Action] = ()) -> Kind | None:
    """Papel do comando; ``None`` se o jogo não o conhece (``execute`` dá a mensagem).

    ``usar`` toma o papel da ação nomeada em ``args`` (``role``: ``action`` ou ``host``). A lista (sem argumentos) e um id
    que não existe são do anfitrião: um jogador não descobre por aí as ações que não são dele.
    """
    if name == USE:
        chosen = next((a for a in actions if args and a.id == args[0]), None)
        return "action" if chosen is not None and chosen.role == "action" else "host"
    if name in PLAYER_READ:
        return "read"
    if name in JOIN:
        return "join"
    if name in ACTIONS:
        return "action"
    if name in TALK:
        return "talk"
    if name in HOST_ONLY:
        return "host"
    return None


def eligible(table: TableMeta, state: GameState) -> list[str]:
    """Os personagens que ainda seguram o fim automático do turno.

    Personagens que ainda contam para o fim automático do turno: ligados a um jogador e de pé
    (hp 0 fica fora de combate e não segura o turno).
    """
    return [
        character_id
        for player in table.players.values()
        for character_id in player.character_ids
        if character_id in state.characters and state.characters[character_id].hp > 0
    ]


def everyone_acted(table: TableMeta, state: GameState) -> bool:
    """Todos os elegíveis já fizeram a ação principal neste turno (e há ao menos um)."""
    waiting = eligible(table, state)
    return bool(waiting) and all(table.acted.get(c) == state.turn for c in waiting)


def phase_refusal(phase: Phase, role: Role, kind: str | None) -> tuple[str, str] | None:
    """O que a fase da mesa recusa a quem pede: ``(código, mensagem)`` ou ``None`` se pode.

    ``kind`` é o papel do comando (``classify``), ``SAY_KIND`` para o texto livre ou ``None`` para um comando que o
    jogo não conhece (segue ao ``execute``, que o recusa). Na sala de espera só se lê, se cria e se edita o personagem; na pausa os
    jogadores só leem (o anfitrião continua); encerrada, só se lê.
    """
    if kind is None or kind == "read":
        return None
    if phase == "ended":
        return "ended", "a partida foi encerrada"
    if phase == "lobby" and kind not in ("join", PERSONAL):
        return "not_started", "a partida ainda não começou"
    if phase == "paused" and role != "host":
        return "paused", "a partida está pausada pelo anfitrião"
    return None
