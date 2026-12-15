"""`usar`: as ações próprias do autor, o verbo que as dispara (o desenho está em docs/desenho-acoes.md)."""

from __future__ import annotations

from devaneio.engine import use_action
from devaneio.rules import all_actions
from devaneio.schema import Action, GameState

from ..session import Session
from .actors import ensure_can_act, resolve_actor
from .errors import CommandError

_ROLES = {"action": "gasta a ação", "host": "do anfitrião"}


def find_action(session: Session, action_id: str) -> Action | None:
    """A ação própria com este id (a do sistema vem antes da da campanha), ou ``None``."""
    return next(
        (a for a in all_actions(session.rules, session.campaign) if a.id == action_id), None
    )


def cmd_use(session: Session, actor: str | None, args: list[str]) -> tuple[GameState, str]:
    """`usar [<ação> [<alvo>]]`: roda uma ação própria; sem argumentos, lista as que existem."""
    if not args:
        return session.state, _listing(session)
    if len(args) > 2:
        raise CommandError("uso: usar <ação> [<alvo>]")
    action = find_action(session, args[0])
    if action is None:
        raise CommandError(f"ação '{args[0]}' não existe; digite `usar` para ver as ações")
    character_id = None
    if action.role == "action":
        character = resolve_actor(session, actor)
        ensure_can_act(session, character)
        character_id = character.id
    result = use_action(
        session.state,
        session.campaign,
        session.rules,
        action,
        character_id=character_id,
        param_id=args[1] if len(args) == 2 else None,
    )
    return result.state, result.text


def _listing(session: Session) -> str:
    actions = all_actions(session.rules, session.campaign)
    if not actions:
        return "Este sistema não tem ações próprias."
    lines = ["Ações (usar <ação> [<alvo>]):"]
    for action in actions:
        aim = f" <{action.param}>" if action.param else ""
        what = f" {action.description}" if action.description else ""
        lines.append(f"  {action.id}{aim}  {action.name} ({_ROLES[action.role]}).{what}")
    return "\n".join(lines)
