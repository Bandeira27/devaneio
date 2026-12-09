"""O jogador mexe no próprio personagem: campos da ficha e inventário.

Não é comando (o texto longo não cabe numa linha), mas a política é a mesma: token, fase da mesa e, aqui, dono do
personagem (nem o anfitrião mexe no de outro). Sob o lock da mesa; o que não muda nada não grava nem gera evento.
"""

from __future__ import annotations

from collections.abc import Callable

from devaneio.engine import game_status
from devaneio.game import (
    CommandError,
    GameOverError,
    Session,
    edit_character_inventory,
    edit_character_sheet,
)
from devaneio.schema import can_see

from . import policy
from .auth import Credential
from .errors import ApiFailure
from .models import CommandResult, InventoryEdit, SheetEdit
from .storage import Storage
from .turns import authenticate, events_view, visible_text


class EditDesk:
    """A edição do personagem pelo dono, sobre a partida de uma mesa."""

    def __init__(
        self,
        storage: Storage,
        load: Callable[[str], Session],
        save: Callable[[str, Session], None],
    ) -> None:
        self._storage = storage
        self._load = load
        self._save = save

    def sheet(
        self, table_id: str, token: Credential, character_id: str, request: SheetEdit
    ) -> CommandResult:
        """Grava os campos enviados; o jogador só alcança os que o papel dele enxerga."""
        return self._run(
            table_id,
            token,
            character_id,
            lambda session, host: edit_character_sheet(
                session,
                character_id,
                request.values,
                allowed={f.id for f in session.campaign.sheet if can_see(f, host=host, owner=True)},
            ),
        )

    def inventory(
        self, table_id: str, token: Credential, character_id: str, request: InventoryEdit
    ) -> CommandResult:
        """Troca o inventário pela lista enviada."""
        return self._run(
            table_id,
            token,
            character_id,
            lambda session, _host: edit_character_inventory(session, character_id, request.items),
        )

    def _run(
        self,
        table_id: str,
        token: Credential,
        character_id: str,
        edit: Callable[[Session, bool], tuple[Session, str]],
    ) -> CommandResult:
        with self._storage.lock(table_id):
            session = self._load(table_id)
            table, _, player = authenticate(session, token)
            if character_id not in player.character_ids:
                raise ApiFailure(403, "forbidden", f"'{character_id}' não é um personagem seu")
            refusal = policy.phase_refusal(table.phase, player.role, policy.PERSONAL)
            if refusal is not None:
                raise ApiFailure(409, *refusal)
            try:
                new_session, text = edit(session, player.role == "host")
            except GameOverError as exc:
                raise ApiFailure(409, "game_over", str(exc)) from None
            except CommandError as exc:
                raise ApiFailure(422, "command_refused", str(exc)) from None
            if new_session.state is not session.state:
                self._save(table_id, new_session)
                self._storage.announce_change(table_id)
        since = len(session.state.events)
        own = frozenset(player.character_ids)
        return CommandResult(
            revision=len(new_session.state.events),
            events=events_view(new_session, since, role=player.role, own=own),
            text=visible_text(text, new_session, since, role=player.role, own=own),
            status=game_status(new_session.state),
            turn_ended=False,
        )
