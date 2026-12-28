"""Serviço da mesa: cada operação da API, sem HTTP.

Só o status das falhas lembra HTTP. Cada operação carrega a partida do banco dentro do lock
da mesa, aplica a regra da mesa e grava. O banco é a fonte única da verdade
(campanha e regras são relidas com a partida); em memória ficam só a coordenação (locks, versão,
vagas de espera) e os parágrafos de narração do LLM, que são exibição descartável.
"""

from __future__ import annotations

import hmac
import sys
import threading
import time
from collections.abc import Callable
from dataclasses import replace
from pathlib import Path
from typing import NamedTuple

from devaneio.engine import EngineError, game_status, known_npc_ids, preview_max_hp, rest_block
from devaneio.game import (
    CommandError,
    GameOverError,
    LlmConfig,
    Player,
    Role,
    Session,
    TableMeta,
    seated,
    start_game,
)
from devaneio.rules import all_actions, declared_resources
from devaneio.schema import Campaign, can_see

from .auth import Credential, hash_secret, new_invite, new_token
from .catalog import Catalog
from .chat import ChatDesk
from .copilot import CopilotDesk
from .editing import EditDesk
from .errors import ApiFailure
from .lifecycle import LifecycleDesk
from .llm_gate import require_llm
from .models import (
    TURN_POLICY,
    ActionInfo,
    BookView,
    CampaignSummary,
    CampaignView,
    CharacterPreview,
    CharacterPreviewRequest,
    ChatMessageView,
    ChatRequest,
    ChatView,
    CommandRequest,
    CommandResult,
    ConversationView,
    CopilotAnswer,
    CopilotRequest,
    CreateTableRequest,
    EventsView,
    InventoryEdit,
    InvitePreview,
    InvitePreviewRequest,
    JoinRequest,
    LifecycleRequest,
    LlmView,
    MyTable,
    PlayerStateView,
    PlayerView,
    RulesView,
    SayRequest,
    SayResult,
    SheetEdit,
    TableCreated,
    TableJoined,
    TableView,
    TalkRequest,
    TalkResult,
    summarize,
)
from .my_tables import MyTables
from .records import TableRecords
from .say import SayDesk
from .storage import Storage
from .talk import TalkDesk
from .turns import apply, authenticate, events_view

MAX_PLAYERS = 8
MAX_TABLES_PER_ACCOUNT = (
    5  # mesas não encerradas que uma conta hospeda; o teto do servidor é à parte (--max-mesas)
)
SAY_COOLDOWN = 5.0  # segundos entre dois textos livres do mesmo jogador
ENDED_KEPT_PER_HOST = (
    5  # mesas encerradas de uma conta que seguem ativas; as mais antigas são arquivadas
)
HOST_ID = "p1"  # o anfitrião é sempre o primeiro jogador da mesa
COPILOT_COOLDOWN = 5.0  # segundos entre duas consultas ao copiloto da mesa


def _news(view: EventsView, cursor: Cursor) -> bool:
    """Se a leitura tem algo que o cliente ainda não viu (e que acorda a espera)."""
    spoke = cursor.speaking is not None and (view.speaking or "") != cursor.speaking
    drafted = cursor.draft is not None and view.draft_seq != cursor.draft
    return bool(view.events or view.talk or view.chat or spoke or drafted)


class Cursor(NamedTuple):
    """Até onde o cliente já leu a mesa.

    A posição do primeiro evento que ainda não viu e o ``seq`` da última fala que viu.
    """

    events: int
    talk: int
    chat: int = 0
    # Quem o cliente sabe que fala com o mestre ("" = ninguém); ``None`` se ele não informa: então isso não acorda a espera.
    speaking: str | None = None
    # O ``draft_seq`` que o cliente já viu; ``None`` se ele não informa: então o rascunho não acorda a espera.
    draft: int | None = None


LLM_NOTICE = (
    "O texto enviado à mesa e o estado da partida (local, grupo, NPCs presentes{with_secrets}, "
    "marcos ativos, eventos que os jogadores veem) vão ao servidor de LLM configurado por quem "
    "roda esta mesa: {description}. {secrets_note}A fala e a narração que o LLM devolve voltam "
    "aos jogadores. O anfitrião também pode consultar um copiloto, que recebe a campanha inteira "
    "(segredos, fatos ocultos e notas privadas inclusive); a resposta dele volta só ao anfitrião."
)
NOTICE_WITH_SECRETS = (", segredos dos NPCs, fatos ocultos e notas privadas da campanha", "")
NOTICE_WITHOUT_SECRETS = ("", "Segredos, fatos ocultos e notas privadas não vão. ")


def _invalid_invite() -> ApiFailure:
    """A falha única para mesa inexistente e convite errado (não revela qual dos dois)."""
    return ApiFailure(401, "invalid_invite", "convite inválido")


def _seat_of(table: TableMeta, account_id: str) -> str | None:
    """O assento que a conta já tem na mesa, se tem."""
    for player_id, player in table.players.items():
        if player.account_id == account_id:
            return player_id
    return None


def _already_seated() -> ApiFailure:
    return ApiFailure(409, "account_already_seated", "esta conta já tem um assento nesta mesa")


def _invite_matches(table: TableMeta, invite_code: str) -> bool:
    """O convite confere com o guardado? Só o hash é guardado; a comparação é em tempo constante."""
    return hmac.compare_digest(hash_secret(invite_code), table.invite_hash)


class TableService:
    """As operações da mesa em grupo (criar, entrar, comandar, ler), sem HTTP."""

    def __init__(
        self,
        catalog: Catalog,
        storage: Storage,
        *,
        llm: LlmConfig | Callable[[], LlmConfig | None] | None = None,
        say_cooldown: float = SAY_COOLDOWN,
        copilot_cooldown: float = COPILOT_COOLDOWN,
        llm_secrets: bool = False,
        token_source: Callable[[], str] = new_token,
        invite_source: Callable[[], str] = new_invite,
        clock: Callable[[], float] = time.time,
        max_tables_per_account: int = MAX_TABLES_PER_ACCOUNT,
    ) -> None:
        self.max_tables_per_account = max_tables_per_account
        self._hosting = (
            threading.Lock()
        )  # a contagem por conta e a gravação, juntas (ver create_table)
        self.catalog = catalog
        self.storage = storage
        # O LLM em uso é consultado a cada pedido (a tela de configuração o troca sem reiniciar). Uma
        # configuração fixa (testes, ou ``None``) vira uma fonte que sempre responde o mesmo.
        self._llm_source: Callable[[], LlmConfig | None] = llm if callable(llm) else (lambda: llm)
        self._llm_secrets = llm_secrets
        self._warned: set[tuple[str, str]] = set()
        self._token_source = token_source
        self._invite_source = invite_source
        self._clock = clock
        self._records = TableRecords(storage, catalog, clock)
        self._editing = EditDesk(storage, self.load_session, self._records.save)
        self._lifecycle = LifecycleDesk(storage, self.load_session, self._records.save, clock)
        self._mine = MyTables(catalog, storage)
        self._say = SayDesk(
            storage,
            self._llm_source,
            (self.load_session, self._records.save),
            say_cooldown,
            llm_secrets,
        )
        # A conversa com o NPC usa o mesmo intervalo do texto livre, mas com vaga própria.
        self._talk = TalkDesk(
            storage,
            self._llm_source,
            (self.load_session, self._records.save),
            say_cooldown,
            llm_secrets,
        )
        self._copilot = CopilotDesk(storage, self._llm_source, self.load_session, copilot_cooldown)
        self._chat = ChatDesk(storage, clock)

    @property
    def llm(self) -> LlmConfig | None:
        """O LLM em uso agora, ou ``None`` (desligado)."""
        return self._llm_source()

    # --- operações ---------------------------------------------------------------

    def list_campaigns(self) -> list[CampaignSummary]:
        """As campanhas do catálogo, só com título e premissa."""
        return self.catalog.summaries()

    def create_table(
        self, request: CreateTableRequest, *, account_id: str | None = None
    ) -> TableCreated:
        """Cria uma mesa a partir de uma campanha do catálogo e devolve o token do anfitrião e o convite.

        Com ``account_id`` (a sessão de quem chama) o assento do anfitrião fica ligado à conta, e a mesa aparece
        nas dela; o token do anfitrião continua valendo neste navegador. Uma conta hospeda no máximo
        ``max_tables_per_account`` mesas ainda não encerradas (``409``), para uma só não esgotar o servidor.
        """
        campaign_path = self.catalog.path(request.campaign_id)
        if campaign_path is None:
            raise ApiFailure(
                404, "campaign_not_found", f"campanha '{request.campaign_id}' não existe"
            )
        if account_id is None:
            self._refuse_full_server()
            return self._create(request, campaign_path, None)
        with (
            self._hosting
        ):  # sem isso, pedidos simultâneos da mesma conta passariam todos pela contagem
            self._archive_old_endings(account_id)  # antes do teto: é o que pode abrir a vaga
            self._refuse_full_server()
            if self._hosted_by(account_id) >= self.max_tables_per_account:
                raise ApiFailure(
                    409,
                    "account_table_limit",
                    f"esta conta já hospeda {self.max_tables_per_account} mesas; encerre ou arquive uma",
                )
            return self._create(request, campaign_path, account_id)

    def _create(
        self, request: CreateTableRequest, campaign_path: Path, account_id: str | None
    ) -> TableCreated:
        token, invite = self._token_source(), self._invite_source()
        host = Player(
            name=request.host_name,
            role="host",
            token_hash=hash_secret(token),
            account_id=account_id,
        )
        table = TableMeta(invite_hash=hash_secret(invite), players={HOST_ID: host}, phase="lobby")
        table_id = self.storage.new_table_id()
        with self.storage.lock(table_id):
            session = replace(start_game(campaign_path, request.seed, start=False), table=table)
            if not self._records.create(
                table_id, session
            ):  # o limite e a gravação são uma transação só
                raise ApiFailure(409, "table_limit", "este servidor já tem o máximo de mesas")
        return TableCreated(
            table_id=table_id,
            host_token=token,
            invite_code=invite,
            table=self._view(table_id, session, table, "host", HOST_ID),
        )

    def _hosted_by(self, account_id: str) -> int:
        """Quantas mesas não encerradas a conta hospeda."""
        return sum(
            1 for mine in self._mine.of(account_id) if mine.role == "host" and mine.phase != "ended"
        )

    def _refuse_full_server(self) -> None:
        """``409`` se o servidor já tem o máximo de mesas: barra cedo e de graça; a gravação confere de novo."""
        if self.storage.count() >= self.storage.max_tables:
            raise ApiFailure(409, "table_limit", "este servidor já tem o máximo de mesas")

    def _archive_old_endings(self, account_id: str) -> None:
        """Arquiva as encerradas mais antigas que a conta hospeda, para criar e encerrar não esgotar o servidor.

        Arquivar tira a mesa do jogo e do teto do servidor; o estado e o log ficam.
        """
        ended = [m for m in self._mine.of(account_id) if m.role == "host" and m.phase == "ended"]
        for mine in ended[ENDED_KEPT_PER_HOST:]:  # ``of`` já vem da mais recente à mais antiga
            with self.storage.lock(mine.table_id):
                if self.storage.archive(mine.table_id):
                    self.storage.announce_change(mine.table_id)

    def preview_invite(self, table_id: str, request: InvitePreviewRequest) -> InvitePreview:
        """O nome da mesa para quem tem um convite válido, antes de entrar.

        Mesma resposta do ``join_table`` para mesa inexistente e convite errado (401). Só o título
        da campanha sai; o limite de jogadores não é consultado, para a prévia não virar oráculo
        de "mesa cheia" sem convite.
        """
        if not self.storage.exists(table_id):
            raise _invalid_invite()
        with self.storage.lock(table_id):
            session = self.load_session(table_id)
        table = session.table
        if table is None or not _invite_matches(table, request.invite_code):
            raise _invalid_invite()
        return InvitePreview(title=session.campaign.title)

    def my_tables(self, account_id: str) -> list[MyTable]:
        """As mesas ativas em que a conta tem assento (``account_id`` vem de uma sessão válida)."""
        return self._mine.of(account_id)

    def invite_is_valid(self, table_id: str, invite_code: str) -> bool:
        """O convite confere com o da mesa? Sem exceção: serve a quem decide por ele (o cadastro de conta)."""
        try:
            self.preview_invite(table_id, InvitePreviewRequest(invite_code=invite_code))
        except ApiFailure:
            return False
        return True

    def join_table(
        self, table_id: str, request: JoinRequest, *, account_id: str | None = None
    ) -> TableJoined:
        """Entrada de um jogador por convite.

        Mesa inexistente e convite errado respondem igual (401), para o convite não servir
        de oráculo de existência; o limite de jogadores só vale depois. Quem entra já com a conta
        (``account_id``) ganha o assento ligado a ela e **não** recebe token de convidado; a mesma
        conta não ocupa dois assentos (409).
        """
        return self._join(table_id, request.name, request.invite_code, account_id)

    def join_by_invitation(
        self, table_id: str, name: str, account_id: str, consume: Callable[[], bool]
    ) -> TableJoined:
        """Entrada de uma conta convidada pelo anfitrião: as mesmas conferências de ``join_table``, sem o código.

        ``consume`` gasta o convite (``direct_invites.py``) e diz se ele ainda existia. Roda sob o lock da mesa, depois
        de todas as conferências e antes de gravar o assento: um convite cancelado a tempo não deixa entrar, e uma
        recusa por nome repetido ou mesa cheia não o gasta.
        """
        return self._join(table_id, name, None, account_id, consume)

    def _join(
        self,
        table_id: str,
        name: str,
        invite_code: str | None,
        account_id: str | None,
        consume: Callable[[], bool] | None = None,
    ) -> TableJoined:
        if not self.storage.exists(table_id):
            raise _invalid_invite()
        with self.storage.lock(table_id):
            session = self.load_session(table_id)
            table = session.table
            if table is None or (
                invite_code is not None and not _invite_matches(table, invite_code)
            ):
                raise _invalid_invite()
            if table.phase == "ended":
                raise ApiFailure(409, "table_ended", "a partida foi encerrada")
            if seated(table.players) >= MAX_PLAYERS:
                raise ApiFailure(409, "table_full", f"a mesa já tem {MAX_PLAYERS} jogadores")
            if name.casefold() in {p.name.casefold() for p in table.players.values()}:
                raise ApiFailure(409, "name_taken", f"já existe um jogador chamado '{name}'")
            if account_id is not None and _seat_of(table, account_id) is not None:
                raise _already_seated()
            if consume is not None and not consume():
                raise ApiFailure(404, "invite_not_found", "não há esse convite")
            token = None if account_id is not None else self._token_source()
            player_id = f"p{len(table.players) + 1}"
            player = Player(
                name=name,
                role="player",
                token_hash=None if token is None else hash_secret(token),
                account_id=account_id,
            )
            table = table.model_copy(update={"players": {**table.players, player_id: player}})
            session = replace(session, table=table)
            self._records.save(table_id, session)
        return TableJoined(
            player_id=player_id,
            token=token,
            table=self._view(table_id, session, table, "player", player_id),
        )

    def claim_seat(self, table_id: str, guest_token: str, account_id: str) -> TableView:
        """Passa o assento de um convidado para uma conta e mata o token de convidado.

        Quem prova ser o assento é o token (``401`` se não é de ninguém); a conta já foi verificada por quem chama.
        Tudo sob o lock da mesa, numa gravação só: dois pedidos pelo mesmo assento não passam os dois. Nome, papel,
        personagens e o resto do jogador não mudam. A conta não pode ter outro assento na mesa (``409``). Mesa
        encerrada aceita (a pessoa ainda lê o desfecho).
        """
        if not self.storage.exists(table_id):
            raise ApiFailure(404, "table_not_found", "mesa não encontrada")
        with self.storage.lock(table_id):
            session = self.load_session(table_id)
            table, player_id, player = authenticate(session, guest_token)
            if _seat_of(table, account_id) is not None:
                raise _already_seated()
            claimed = player.model_copy(update={"account_id": account_id, "token_hash": None})
            table = table.model_copy(update={"players": {**table.players, player_id: claimed}})
            session = replace(session, table=table)
            self._records.save(table_id, session)
        return self._view(table_id, session, table, claimed.role, player_id)

    def get_events(
        self,
        table_id: str,
        token: Credential | None,
        since: int,
        *,
        wait: float = 0,
        since_talk: int = 0,
        since_chat: int | None = None,
        since_speaking: str | None = None,
        since_draft: int | None = None,
        given_up: Callable[[], bool] = lambda: False,
    ) -> EventsView:
        """Eventos e falas novos desde a última leitura, com espera opcional.

        Eventos de posição ``since`` em diante e falas com ``seq`` > ``since_talk``. Com
        ``wait`` > 0 e nada novo, espera até ``wait`` segundos por uma gravação da mesa
        (long-poll); acima de ``MAX_WAITERS`` esperas na mesa, responde de imediato.

        Com ``wait`` > 0 e sem ``since_talk``, o mural não conta como novidade: só falas
        posteriores a esta chamada acordam a espera (senão um cliente que não devolve
        ``talk_seq`` giraria sem esperar, relendo o banco a cada volta). Com o chat é igual, mas
        só quando ``since_chat`` falta: um ``0`` explícito é "desde o começo" e conta, para uma
        mensagem enviada entre duas chamadas de um chat ainda vazio não se perder.

        ``since_speaking`` é o jogador que o cliente sabe estar falando com o mestre (vazio se ninguém): se a
        mesa já está diferente, ou muda durante a espera, a resposta volta na hora com o ``speaking`` novo. Sem
        ele, quem fala com o mestre nunca acorda a espera (o ``speaking`` só vem junto do que a acordou).

        ``since_draft`` é o ``draft_seq`` que o cliente já viu: cada frase nova da narração em escrita o muda e
        acorda a espera. Sem ele, o rascunho só vem junto do que a acordou.

        ``given_up`` diz se quem pediu já foi embora; é conferido sempre que a espera acorda (``wake_waiters``).
        """
        # Antes da carga: uma gravação entre as duas deixaria a visão velha com a versão nova.
        # Só com mesa existente, porque ``version`` cria entrada e o id ainda não foi validado.
        seen = self.storage.version(table_id) if self.storage.exists(table_id) else 0
        cursor = Cursor(since, since_talk, since_chat or 0, since_speaking, since_draft)
        view = self._events_view(table_id, token, cursor)
        if wait > 0 and since_talk == 0:
            cursor = cursor._replace(talk=view.talk_seq)
            view = view.model_copy(update={"talk": []})
        if wait > 0 and since_chat is None:
            cursor = cursor._replace(chat=view.chat_seq)
            view = view.model_copy(update={"chat": []})
        if _news(view, cursor) or wait <= 0 or not self.storage.enter_wait(table_id):
            return view
        try:
            return self._wait_for_events(
                table_id, token, cursor, wait=wait, view=view, seen=seen, given_up=given_up
            )
        finally:
            self.storage.leave_wait(table_id)

    def _events_view(self, table_id: str, token: Credential | None, cursor: Cursor) -> EventsView:
        # O rascunho antes dos eventos: a gravação tira um depois de pôr o outro, nunca some com os dois.
        draft, draft_seq = (
            self.storage.presentation(table_id).draft()
            if self.storage.exists(table_id)
            else (None, 0)
        )
        session, table, player_id, player = self._open(table_id, token)
        presentation = self.storage.presentation(table_id)
        talk, talk_seq = presentation.talk_since(cursor.talk)
        chat = self._chat.since(table_id, cursor.chat, player_id, table)
        return EventsView(
            speaking=self.storage.speaking(table_id),
            draft=draft,
            draft_seq=draft_seq,
            revision=len(session.state.events),
            events=events_view(
                session,
                cursor.events,
                presentation.narrations(),
                role=player.role,
                own=frozenset(player.character_ids),
            ),
            talk=talk,
            talk_seq=talk_seq,
            chat=chat.messages,
            chat_seq=chat.chat_seq,
        )

    def _wait_for_events(
        self,
        table_id: str,
        token: Credential | None,
        cursor: Cursor,
        *,
        wait: float,
        view: EventsView,
        seen: int,
        given_up: Callable[[], bool],
    ) -> EventsView:
        deadline = self.storage.now() + wait
        changed = self.storage.condition(table_id)
        while not _news(view, cursor):
            baseline = seen

            def moved(baseline: int = baseline) -> bool:
                return given_up() or self.storage.version(table_id) != baseline

            with changed:  # o lock da mesa: wait() o solta enquanto espera
                remaining = deadline - self.storage.now()
                if remaining <= 0 or not changed.wait_for(moved, remaining) or given_up():
                    return view
                seen = self.storage.version(table_id)
            view = self._events_view(table_id, token, cursor)
        return view

    def wake_waiters(self, table_id: str) -> None:
        """Acorda as esperas da mesa para reverem se ainda vale esperar."""
        self.storage.wake(table_id)

    def post_chat(
        self, table_id: str, token: Credential | None, request: ChatRequest
    ) -> ChatMessageView:
        """Envia uma mensagem ao chat da mesa (ver ``chat.ChatDesk``)."""
        return self._chat.post(table_id, token, request)

    def get_chat(self, table_id: str, token: Credential | None, since: int) -> ChatView:
        """O histórico do chat desde ``since``."""
        return self._chat.read(table_id, token, since)

    def run_command(
        self, table_id: str, token: Credential | None, request: CommandRequest
    ) -> CommandResult:
        """Executa um comando de um jogador.

        Autentica, aplica a política da mesa (papel, dono do personagem, revisão, uma ação
        principal por personagem por turno), executa no motor e grava. Tudo dentro do lock
        da mesa; se qualquer passo recusa, nada é gravado.
        """
        if not self.storage.exists(table_id):
            raise ApiFailure(404, "table_not_found", "mesa não encontrada")
        if token is None:
            raise ApiFailure(401, "unauthorized", "token ausente")
        with self.storage.lock(table_id):
            session = self.load_session(table_id)
            table, player_id, player = authenticate(session, token)
            try:
                result, new_session, new_table = apply(session, table, player_id, player, request)
            except GameOverError as exc:
                raise ApiFailure(409, "game_over", str(exc)) from None
            except CommandError as exc:
                raise ApiFailure(422, "command_refused", str(exc)) from None
            if new_session.state is not session.state or new_table is not table:
                self._records.save(table_id, replace(new_session, table=new_table))
                self.storage.announce_change(table_id)
        return result

    def edit_sheet(
        self, table_id: str, token: Credential | None, character_id: str, request: SheetEdit
    ) -> CommandResult:
        """O dono do personagem grava campos da ficha (ver ``editing.EditDesk``)."""
        if not self.storage.exists(table_id):
            raise ApiFailure(404, "table_not_found", "mesa não encontrada")
        if token is None:
            raise ApiFailure(401, "unauthorized", "token ausente")
        return self._editing.sheet(table_id, token, character_id, request)

    def edit_inventory(
        self, table_id: str, token: Credential | None, character_id: str, request: InventoryEdit
    ) -> CommandResult:
        """O dono do personagem reorganiza o inventário (ver ``editing.EditDesk``)."""
        if not self.storage.exists(table_id):
            raise ApiFailure(404, "table_not_found", "mesa não encontrada")
        if token is None:
            raise ApiFailure(401, "unauthorized", "token ausente")
        return self._editing.inventory(table_id, token, character_id, request)

    def preview_character(
        self, table_id: str, token: Credential | None, request: CharacterPreviewRequest
    ) -> CharacterPreview:
        """A vida que os atributos escolhidos dariam, para a tela de criação; não grava nada."""
        session, _, _, _ = self._open(table_id, token)
        try:
            max_hp = preview_max_hp(session.campaign, session.rules, request.attributes)
        except EngineError as exc:
            raise ApiFailure(422, "command_refused", str(exc)) from None
        return CharacterPreview(max_hp=max_hp)

    def say(self, table_id: str, token: Credential | None, request: SayRequest) -> SayResult:
        """Texto livre pelo LLM do anfitrião (ver ``say.SayDesk``)."""
        require_llm(self._llm_source)
        if not self.storage.exists(table_id):
            raise ApiFailure(404, "table_not_found", "mesa não encontrada")
        if token is None:
            raise ApiFailure(401, "unauthorized", "token ausente")
        return self._say.run(table_id, token, request)

    def talk(self, table_id: str, token: Credential | None, request: TalkRequest) -> TalkResult:
        """Fala com um NPC pelo LLM do anfitrião (ver ``talk.TalkDesk``)."""
        require_llm(self._llm_source)
        if not self.storage.exists(table_id):
            raise ApiFailure(404, "table_not_found", "mesa não encontrada")
        if token is None:
            raise ApiFailure(401, "unauthorized", "token ausente")
        return self._talk.run(table_id, token, request)

    def copilot(
        self, table_id: str, token: Credential | None, request: CopilotRequest
    ) -> CopilotAnswer:
        """Consulta ao copiloto do anfitrião (ver ``copilot.CopilotDesk``)."""
        require_llm(self._llm_source)
        if not self.storage.exists(table_id):
            raise ApiFailure(404, "table_not_found", "mesa não encontrada")
        if token is None:
            raise ApiFailure(401, "unauthorized", "token ausente")
        return self._copilot.run(table_id, token, request)

    def get_table(self, table_id: str, token: Credential | None) -> TableView:
        """A mesa como o papel de quem pergunta pode ver."""
        session, table, player_id, player = self._open(table_id, token)
        return self._view(table_id, session, table, player.role, player_id)

    def set_phase(
        self, table_id: str, token: Credential | None, request: LifecycleRequest
    ) -> TableView:
        """Inicia, pausa, retoma ou encerra a partida (só o anfitrião); devolve a mesa como ele a vê."""
        if not self.storage.exists(table_id):
            raise ApiFailure(404, "table_not_found", "mesa não encontrada")
        if token is None:
            raise ApiFailure(401, "unauthorized", "token ausente")
        session, table, player_id = self._lifecycle.run(table_id, token, request)
        return self._view(table_id, session, table, "host", player_id)

    def get_campaign(self, table_id: str, token: Credential | None) -> Campaign | CampaignView:
        """A campanha como o papel de quem pergunta pode ver.

        A campanha inteira só para o anfitrião (o mestre); o jogador comum recebe a visão do
        que o ``olhar`` mostra, derivada do estado atual.
        """
        session, _, _, player = self._open(table_id, token)
        if player.role == "host":
            return session.campaign
        return CampaignView.of(session.campaign, session.state)

    def get_book(self, table_id: str, token: Credential | None) -> BookView:
        """O Livro da mesa: o que o grupo já conheceu do mundo, igual para todos os papéis."""
        session, _, _, _ = self._open(table_id, token)
        return BookView.of(session.campaign, session.state, session.rules)

    def get_conversation(
        self, table_id: str, token: Credential | None, npc_id: str
    ) -> ConversationView:
        """A conversa do grupo com um NPC: os tópicos abertos e o histórico, iguais para todos.

        O jogador só lê a de um NPC que o Livro já mostra; o anfitrião, a de qualquer NPC da
        campanha. Um NPC que não existe e um que o grupo não conheceu dão a mesma recusa.
        """
        session, _, _, player = self._open(table_id, token)
        exists = any(n.id == npc_id for n in session.campaign.npcs)
        if not exists or (player.role != "host" and npc_id not in known_npc_ids(session.state)):
            raise ApiFailure(404, "npc_not_found", "npc não encontrado")
        return ConversationView.of(session.campaign, session.state, session.rules, npc_id)

    def get_rules(self, table_id: str, token: Credential | None) -> RulesView:
        """O sistema de regras da mesa, para qualquer jogador.

        Alimenta os botões de ação, o formulário de personagem e a ficha. Regra do sistema é dado
        público; dos recursos (do sistema e da campanha) e dos campos da ficha, o jogador não recebe
        os que só o anfitrião vê.
        """
        session, _, _, player = self._open(table_id, token)
        host = player.role == "host"
        declared = [
            r
            for r in declared_resources(session.rules, session.campaign)
            if can_see(r, host=host, owner=True)  # visível a quem pede em algum personagem
        ]
        fields = [f for f in session.campaign.sheet if can_see(f, host=host, owner=True)]
        return RulesView.of(
            session.rules,
            declared,
            fields,
            session.campaign.starting_kit,
            dice_animation=session.campaign.dice_animation,
            test_skills=session.campaign.test_skills,
            host=host,
        )

    # --- apoio -------------------------------------------------------------------

    def _open(
        self, table_id: str, token: Credential | None
    ) -> tuple[Session, TableMeta, str, Player]:
        """Carrega a mesa e autentica o jogador.

        404 e 401 saem daqui; partida ilegível é erro interno (a mensagem citaria
        trechos do dado). Limite conhecido: os hashes vivem na mesa guardada, então um token
        errado custa uma carga da partida.
        """
        if not self.storage.exists(table_id):
            raise ApiFailure(404, "table_not_found", "mesa não encontrada")
        if token is None:
            raise ApiFailure(401, "unauthorized", "token ausente")
        with self.storage.lock(table_id):
            session = self.load_session(table_id)
        table, player_id, player = authenticate(session, token)
        return session, table, player_id, player

    def load_session(self, table_id: str) -> Session:
        """Carrega a partida de uma mesa; registro ilegível é erro interno, sem citar o dado."""
        session = self._records.load(table_id)
        if not session.warnings:  # já salva com o conteúdo novo: um aviso futuro volta a valer
            self._warned = {w for w in self._warned if w[0] != table_id}
        for warning in session.warnings:
            if (table_id, warning) not in self._warned:  # uma vez por mesa, até salvar
                self._warned.add((table_id, warning))
                print(f"mesa {table_id}: {warning}", file=sys.stderr)
        return session

    def _llm_view(self) -> LlmView:
        llm = self.llm
        if llm is None:
            return LlmView(enabled=False)
        with_secrets, secrets_note = (
            NOTICE_WITH_SECRETS if self._llm_secrets else NOTICE_WITHOUT_SECRETS
        )
        return LlmView(
            enabled=True,
            description=llm.description,
            notice=LLM_NOTICE.format(
                description=llm.description,
                with_secrets=with_secrets,
                secrets_note=secrets_note,
            ),
            secrets=self._llm_secrets,
        )

    def _view(
        self, table_id: str, session: Session, table: TableMeta, role: Role, you: str
    ) -> TableView:
        state = session.state
        return TableView(
            table_id=table_id,
            role=role,
            campaign=summarize(session.campaign),
            players=[
                PlayerView(id=pid, name=p.name, role=p.role, character_ids=list(p.character_ids))
                for pid, p in table.players.items()
            ],
            turn_policy=TURN_POLICY,
            acted=dict(table.acted),
            revision=len(session.state.events),
            status=game_status(session.state),
            phase=table.phase,
            elapsed_seconds=table.elapsed(self._clock()),
            llm=self._llm_view(),
            rest_block=rest_block(state, session.campaign, session.rules) if role == "host" else "",
            you=you,
            actions=[
                ActionInfo(
                    id=a.id,
                    name=a.name,
                    description=a.description,
                    role=a.role,
                    param=a.param,
                )
                for a in all_actions(session.rules, session.campaign)
                if role == "host" or a.role == "action"
            ],
            state=state
            if role == "host"
            else PlayerStateView.of(
                state, session.campaign, session.rules, frozenset(table.players[you].character_ids)
            ),
        )
