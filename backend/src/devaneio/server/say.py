"""Texto livre pela mesa.

O LLM do anfitrião PROPÕE ações, cada uma passa pela política do jogador e pelo motor, e a proposta
inteira gasta uma ação principal do personagem.

Três fases: (1) sob o lock da mesa, confere tudo e para se algo recusa; (2) SEM o lock, chama o LLM
(pode levar minutos e não pode travar os comandos); (3) sob o lock de novo, grava só se a mesa
continua como era, senão ``409`` e a tentativa se perde.
"""

from __future__ import annotations

import sys
from collections.abc import Callable
from dataclasses import replace
from functools import partial

from devaneio.engine import game_status, recap
from devaneio.game import (
    ChatClient,
    CommandError,
    FreeformResult,
    GameOverError,
    LlmConfig,
    LlmUnavailableError,
    Player,
    Session,
    TableMeta,
    connect_llm,
    execute,
    narrate_batch,
    parse_line,
    run_freeform,
)
from devaneio.rules import all_actions

from . import policy
from .auth import Credential
from .errors import ApiFailure
from .llm_gate import SAY, measured, require_llm, reserve
from .models import SayRequest, SayResult
from .storage import Storage
from .turns import (
    authenticate,
    authorize_proposal,
    check_say,
    close_turn_if_all_acted,
    events_view,
    hidden_from_everyone,
    speaker,
)


def _spends_action(session: Session, command: str) -> bool:
    """Se o comando que o mestre executou gasta a ação principal do jogador (pelo papel, ``usar`` inclusive)."""
    _, name, args = parse_line(command)
    return policy.classify(name, args, all_actions(session.rules, session.campaign)) == "action"


class SayDesk:
    """O balcão do texto livre: valida o pedido, chama o LLM fora do lock da mesa e aplica o que ele propôs."""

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
        self._cooldown = cooldown  # segundos entre dois textos livres do mesmo jogador
        self._secrets = secrets  # os segredos dos NPCs vão ao LLM (a fala dele chega a todos)
        # Carrega a partida (erro interno se ela estiver ilegível) e a regrava; os dois sob o lock da mesa.
        self._load, self._save = stores

    def run(self, table_id: str, token: Credential, request: SayRequest) -> SayResult:
        """Aplica um texto livre: o LLM propõe ações, cada uma passa pela política da mesa, e a proposta inteira gasta uma ação."""
        storage = self._storage
        with storage.lock(table_id):  # fase 1
            session = self._load(table_id)
            table, player_id, player = authenticate(session, token)
            who, text = speaker(session.state, player, request.text)
            refusal = policy.phase_refusal(table.phase, player.role, policy.SAY_KIND)
            if refusal is not None:
                raise ApiFailure(409, *refusal)
            check_say(table, session.state, who, request.revision)
        reserve(storage, table_id, SAY, player_id, self._cooldown)
        try:
            with measured(storage, SAY):
                return self._with_llm(table_id, (session, table, player, who, text), player_id)
        finally:
            storage.leave_slot(table_id, SAY.kind)

    def _with_llm(
        self,
        table_id: str,
        sent: tuple[Session, TableMeta, Player, str, str],
        player_id: str,
    ) -> SayResult:
        session, table, player, who, text = sent
        client = connect_llm(require_llm(self._llm))
        revision = len(session.state.events)
        self._speaking(
            table_id, player_id
        )  # a mesa vê quem o mestre está lendo, até o fim da chamada
        with self._storage.lock(table_id):
            self._storage.presentation(
                table_id
            ).end_draft()  # o rascunho interrompido da vez passada
        try:
            return self._think(table_id, (session, table, player, who, text), client, revision)
        finally:
            with self._storage.lock(table_id):
                # Qualquer saída sem gravar (recusa, erro) deixa o que foi escrito sem valer.
                self._storage.presentation(table_id).interrupt_draft(revision)
            self._speaking(table_id, None)

    def _speaking(self, table_id: str, player_id: str | None) -> None:
        with self._storage.lock(table_id):
            self._storage.set_speaking(table_id, player_id)

    def _think(
        self,
        table_id: str,
        sent: tuple[Session, TableMeta, Player, str, str],
        client: ChatClient,
        revision: int,
    ) -> SayResult:
        session, table, player, who, text = sent
        try:  # fase 2, sem lock
            freeform = run_freeform(
                replace(session, llm=client),
                text,
                actor=who,
                allow=lambda working, line: authorize_proposal(player, working, line),
                hide_events=hidden_from_everyone(session),
                include_private=self._secrets,
            )
        except GameOverError as exc:
            raise ApiFailure(409, "game_over", str(exc)) from None
        except LlmUnavailableError as exc:
            print(f"llm: {exc}", file=sys.stderr)  # o detalhe fica com quem roda o servidor
            raise ApiFailure(
                502, "llm_unavailable", "o servidor de LLM não respondeu direito"
            ) from None
        except CommandError as exc:
            raise ApiFailure(422, "command_refused", str(exc)) from None

        new_session, new_table, turn_ended = freeform.session, table, False
        if any(_spends_action(session, c) for c in freeform.commands):
            new_table = table.model_copy(update={"acted": {**table.acted, who: session.state.turn}})
            new_session, _, turn_ended = close_turn_if_all_acted(new_session, new_table, "")
        fresh_events = new_session.state.events[revision:]
        narrations = {}
        if fresh_events:
            stream = not self._rolls_dice(new_session, revision)
            narrations = self._narration(
                client, new_session, revision, partial(self._piece, table_id) if stream else None
            )

        with self._storage.lock(table_id):  # fase 3
            current = self._load(table_id)
            if len(current.state.events) != revision or current.table != table:
                # A mesa andou enquanto o mestre pensava: a proposta é revalidada no estado de agora.
                new_session, new_table, turn_ended = self._replay(current, player, who, freeform)
                revision = len(current.state.events)
                fresh_events = new_session.state.events[revision:]
                narrations = {}  # a narração foi escrita sobre o estado antigo: vale a prosa da gramática
            if fresh_events:
                self._save(table_id, replace(new_session, table=new_table))
                self._storage.presentation(table_id).store_narrations(narrations)
            if narrations:
                self._storage.presentation(table_id).end_draft()
            else:
                self._storage.presentation(table_id).interrupt_draft(len(new_session.state.events))
            if (
                freeform.say
            ):  # a fala vai a todos, com ou sem evento novo; vem antes dos eventos da ação
                self._storage.presentation(table_id).add_talk(
                    after=revision, to=who, text=freeform.say
                )
            if fresh_events or freeform.say:
                self._storage.announce_change(table_id)
        shown = events_view(
            new_session,
            revision,
            self._storage.presentation(table_id).narrations(),
            role=player.role,
            own=frozenset(player.character_ids),
        )
        return SayResult(
            revision=len(new_session.state.events),
            events=shown,
            text="\n".join(e.text for e in shown),
            status=game_status(new_session.state),
            turn_ended=turn_ended,
            say=freeform.say,
            commands=list(freeform.commands),
        )

    @staticmethod
    def _replay(
        current: Session, player: Player, who: str, freeform: FreeformResult
    ) -> tuple[Session, TableMeta, bool]:
        """A revalidação: as ações propostas vão ao estado de agora, pela mesma política, ou a recusa diz o motivo.

        Confere de novo fase, fim de partida e a ação principal de quem falou (``check_say`` com a revisão de
        agora); depois executa cada ação como o jogador faria. Tudo ou nada, como na proposta original.
        """
        table = current.table
        if table is None:
            raise ApiFailure(404, "table_not_found", "mesa não encontrada")
        refusal = policy.phase_refusal(table.phase, player.role, policy.SAY_KIND)
        if refusal is not None:
            raise ApiFailure(409, *refusal)
        check_say(table, current.state, who, len(current.state.events))
        working = current
        try:
            for command in freeform.commands:
                line = f"{who}: {command}"
                authorize_proposal(player, working, line)
                working, _ = execute(working, line)
        except GameOverError as exc:
            raise ApiFailure(409, "game_over", str(exc)) from None
        except CommandError as exc:
            raise ApiFailure(
                409, "say_stale", f"a ação não vale mais com a mesa como ficou: {exc}"
            ) from None
        turn_ended = False
        if any(_spends_action(current, c) for c in freeform.commands):
            table = table.model_copy(update={"acted": {**table.acted, who: current.state.turn}})
            working, _, turn_ended = close_turn_if_all_acted(working, table, "")
        return working, table, turn_ended

    def _piece(self, table_id: str, text: str) -> None:
        with self._storage.lock(table_id):
            self._storage.presentation(table_id).add_piece(text)
            self._storage.announce_change(table_id)

    @staticmethod
    def _rolls_dice(session: Session, start: int) -> bool:
        """Se o lote rolou dado: a narração não pode contar o resultado antes de ele ser gravado.

        Antes disso a mesa ainda pode mudar, e o teste ser rolado de novo com outro resultado.
        """
        events = events_view(session, start, role="host", own=frozenset())
        return any(e.d20 is not None or e.d6 is not None for e in events)

    @staticmethod
    def _narration(
        client: ChatClient,
        session: Session,
        start: int,
        on_piece: Callable[[str], None] | None = None,
    ) -> dict[int, str]:
        """A narração do LLM no primeiro evento novo que os jogadores veem.

        O parágrafo é igual para todos os jogadores, então não pode citar o que só o anfitrião vê (evento sobre NPC escondido). Se
        o LLM falhar, nada: ``narration`` fica ``None`` e vale a prosa da gramática.
        """
        state = session.state
        hidden = hidden_from_everyone(session)
        visible = [i for i in range(start, len(state.events)) if i not in hidden]
        if not visible:
            return {}
        # A memória é a de todos, sem os eventos do lote (eles vão em "Eventos").
        memory = recap(
            state,
            session.campaign,
            session.rules,
            hide_events=hidden | frozenset(range(start, len(state.events))),
        )
        paragraph, note = narrate_batch(
            client,
            session.campaign,
            state,
            [state.events[i].text for i in visible],
            memory,
            on_piece=on_piece,
        )
        if paragraph is None:
            print(f"llm: {note}", file=sys.stderr)
            return {}
        return {visible[0]: paragraph}
