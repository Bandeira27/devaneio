"""Conversa livre com um NPC pela mesa.

O LLM do anfitrião escolhe o tópico e dá a voz do NPC; o motor decide o que vale. Mesmas três fases
do texto livre: (1) sob o lock, confere tudo e para se algo recusa; (2) SEM o lock, faz as duas
chamadas ao LLM; (3) sob o lock de novo, **revalida a conversa no estado de então** e grava. Conversar
é mais frequente que o texto livre, então um evento alheio no meio do caminho não perde a conversa: só
a recusa o motor (NPC que saiu, tópico já conversado) vira ``409 talk_stale``.
"""

from __future__ import annotations

import sys
from collections.abc import Callable
from dataclasses import replace

from devaneio.engine import GameStatus, game_status
from devaneio.game import (
    CommandError,
    GameOverError,
    LlmConfig,
    LlmUnavailableError,
    Player,
    Session,
    TableMeta,
    TalkProposal,
    connect_llm,
    ensure_talk,
    propose_talk,
    run_talk,
)

from . import policy
from .auth import Credential
from .errors import ApiFailure
from .llm_gate import TALK, measured, require_llm, reserve
from .models import TalkRequest, TalkResult
from .storage import Storage
from .turns import (
    acting_character,
    authenticate,
    check_target,
    close_turn_if_all_acted,
    events_view,
)


class TalkDesk:
    """O balcão da conversa com NPC: valida, chama o LLM fora do lock da mesa e aplica o que o motor aceita."""

    def __init__(
        self,
        storage: Storage,
        llm: Callable[[], LlmConfig | None],
        stores: tuple[Callable[[str], Session], Callable[[str, Session], None]],
        cooldown: float,
        secrets: bool,
    ) -> None:
        self._storage = storage
        self._llm = llm  # consultado a cada chamada: a tela de configuração o troca sem reiniciar
        self._cooldown = cooldown  # segundos entre duas conversas do mesmo jogador
        self._secrets = (
            secrets  # o que só o anfitrião sabe do NPC vai ao LLM (a fala chega a todos)
        )
        self._load, self._save = stores

    def run(self, table_id: str, token: Credential, request: TalkRequest) -> TalkResult:
        """Aplica uma fala a um NPC: o LLM escolhe o tópico e responde, o motor valida e grava."""
        storage = self._storage
        with storage.lock(table_id):  # fase 1
            session = self._load(table_id)
            table, player_id, player = authenticate(session, token)
            who = acting_character(player, request.character)
            _check_phase(table, player, session)
            if request.revision != len(session.state.events):
                raise ApiFailure(
                    409,
                    "stale_revision",
                    f"a mesa está na revisão {len(session.state.events)}, não em {request.revision}: releia",
                )
            check_target(session.state, player, "falar", [request.npc])
            try:
                ensure_talk(session, who, request.npc)
            except CommandError as exc:
                raise ApiFailure(422, "command_refused", str(exc)) from None
        reserve(storage, table_id, TALK, player_id, self._cooldown)
        try:
            with measured(storage, TALK):
                return self._with_llm(table_id, session, player, who, request)
        finally:
            storage.leave_slot(table_id, TALK.kind)

    def _with_llm(
        self, table_id: str, session: Session, player: Player, who: str, request: TalkRequest
    ) -> TalkResult:
        client = connect_llm(require_llm(self._llm))
        try:  # fase 2, sem lock
            proposal = propose_talk(
                replace(session, llm=client),
                actor=who,
                npc_id=request.npc,
                text=request.text,
                include_private=self._secrets,
            )
        except LlmUnavailableError as exc:
            print(f"llm: {exc}", file=sys.stderr)  # o detalhe fica com quem roda o servidor
            raise ApiFailure(
                502, "llm_unavailable", "o servidor de LLM não respondeu direito"
            ) from None
        except CommandError as exc:
            raise ApiFailure(422, "command_refused", str(exc)) from None

        with self._storage.lock(table_id):  # fase 3
            current = self._load(table_id)
            table = current.table
            if table is None:
                raise ApiFailure(404, "table_not_found", "mesa não encontrada")
            _check_phase(table, player, current)
            seen = len(current.state.events)
            applied, ended, table = self._apply(current, table, proposal, who, request.npc)
            self._save(table_id, replace(applied, table=table))
            self._storage.announce_change(table_id)
        shown = events_view(applied, seen, role=player.role, own=frozenset(player.character_ids))
        return TalkResult(
            revision=len(applied.state.events),
            events=shown,
            text="\n".join(e.text for e in shown),
            status=game_status(applied.state),
            turn_ended=ended,
            topic_id=proposal.topic_id,
            reply=_reply_of(applied, seen),
        )

    @staticmethod
    def _apply(
        current: Session, table: TableMeta, proposal: TalkProposal, who: str, npc_id: str
    ) -> tuple[Session, bool, TableMeta]:
        """A revalidação: o motor aplica a proposta no estado de agora, ou ``409 talk_stale``."""
        try:
            applied, _ = run_talk(current, proposal, actor=who, npc_id=npc_id)
        except GameOverError as exc:
            raise ApiFailure(409, "game_over", str(exc)) from None
        except CommandError as exc:
            raise ApiFailure(409, "talk_stale", f"a conversa não vale mais: {exc}") from None
        if not proposal.costs_action:
            return applied, False, table
        if table.acted.get(who) == current.state.turn:
            raise ApiFailure(409, "already_acted", f"'{who}' já agiu neste turno")
        table = table.model_copy(update={"acted": {**table.acted, who: current.state.turn}})
        applied, _, ended = close_turn_if_all_acted(applied, table, "")
        return applied, ended, table


def _check_phase(table: TableMeta, player: Player, session: Session) -> None:
    refusal = policy.phase_refusal(table.phase, player.role, "talk")
    if refusal is not None:
        raise ApiFailure(409, *refusal)
    status = game_status(session.state)
    if status is not GameStatus.ACTIVE:
        raise ApiFailure(409, "game_over", str(GameOverError(status)))


def _reply_of(session: Session, since: int) -> str:
    """A fala do NPC no último ``talk`` gravado desde ``since``."""
    talks = [e for e in session.state.events[since:] if e.kind == "talk"]
    return str(talks[-1].data.get("reply", "")) if talks else ""
