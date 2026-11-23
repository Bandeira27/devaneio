"""Comandos do anfitrião que mexem em recursos: `mudar` soma ou subtrai, `definir` põe um valor."""

from __future__ import annotations

from devaneio.engine import change_resource, set_resource
from devaneio.schema import GameState

from ..session import Session
from .actors import kind_of_target
from .errors import CommandError


def cmd_change_resource(
    session: Session, _actor: str | None, args: list[str]
) -> tuple[GameState, str]:
    """`mudar <alvo> <RECURSO> <+N|-N>`: soma ou subtrai, parando no limite do recurso."""
    if len(args) != 3 or not _is_int(args[2]):
        raise CommandError("uso: mudar <alvo> <RECURSO> <+N|-N>")
    target_id, resource_id, by = args[0], args[1].upper(), int(args[2])
    result = change_resource(
        session.state,
        session.campaign,
        session.rules,
        target_kind=kind_of_target(session.state, target_id),
        target_id=target_id,
        resource_id=resource_id,
        by=by,
    )
    return result.state, result.text


def cmd_set_resource(
    session: Session, _actor: str | None, args: list[str]
) -> tuple[GameState, str]:
    """`definir <alvo> <RECURSO> <N>`: põe o recurso num valor dentro dos limites."""
    if len(args) != 3 or not _is_int(args[2]):
        raise CommandError("uso: definir <alvo> <RECURSO> <N>")
    target_id, resource_id, value = args[0], args[1].upper(), int(args[2])
    result = set_resource(
        session.state,
        session.campaign,
        session.rules,
        target_kind=kind_of_target(session.state, target_id),
        target_id=target_id,
        resource_id=resource_id,
        value=value,
    )
    return result.state, result.text


def _is_int(text: str) -> bool:
    """Inteiro com no máximo um sinal na frente (``+3``, ``-3``, ``3``); ``+-3`` não é."""
    digits = text[1:] if text[:1] in ("+", "-") else text
    return digits.isascii() and digits.isdigit()
