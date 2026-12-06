"""Edição do personagem pelo jogador: ficha e inventário, sobre a sessão, sem passar pelo interpretador de comandos."""

from __future__ import annotations

from collections.abc import Collection, Mapping
from dataclasses import replace

from devaneio.engine import EngineError, GameStatus, edit_inventory, edit_sheet, game_status

from .commands import CommandError, GameOverError
from .session import Session


def edit_character_sheet(
    session: Session,
    character_id: str,
    values: Mapping[str, str],
    *,
    allowed: Collection[str],
) -> tuple[Session, str]:
    """Grava os campos da ficha; devolve a sessão nova e a linha do evento (vazia se nada mudou)."""
    _require_active(session)
    try:
        result = edit_sheet(
            session.state,
            session.campaign,
            character_id=character_id,
            values=values,
            allowed=allowed,
        )
    except EngineError as exc:
        raise CommandError(str(exc)) from None
    return replace(session, state=result.state), result.text


def edit_character_inventory(
    session: Session, character_id: str, items: list[str]
) -> tuple[Session, str]:
    """Troca o inventário pela lista dada; devolve a sessão nova e a linha do evento."""
    _require_active(session)
    try:
        result = edit_inventory(
            session.state, session.rules, character_id=character_id, items=items
        )
    except EngineError as exc:
        raise CommandError(str(exc)) from None
    return replace(session, state=result.state), result.text


def _require_active(session: Session) -> None:
    status = game_status(session.state)
    if status is not GameStatus.ACTIVE:
        raise GameOverError(status)
