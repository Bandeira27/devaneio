"""Adaptador HTTP sobre ``TableService``: roteamento, JSON e mapeamento de erros.

Só biblioteca padrão (``http.server``). O handler é a fronteira de execução: qualquer
exceção não prevista vira ``500`` genérico com traceback no stderr, nunca no corpo.
"""

from __future__ import annotations

import contextlib
import json
import re
import socket
import sys
import threading
import time
import traceback
from collections import Counter
from collections.abc import Callable, Iterator
from datetime import datetime
from http.server import ThreadingHTTPServer
from pathlib import Path
from typing import Any, ClassVar, TypeVar
from urllib.parse import parse_qs, urlsplit

from pydantic import BaseModel, ValidationError

from .accesslog import access_line, printable, use_color
from .account_api import AccountApi
from .account_handlers import AccountHandlers
from .accounts import AccountService
from .app import TableService
from .direct_invites import DirectInvites
from .editor import (
    FORWARDING_HEADERS,
    MAX_EDITOR_BODY,
    EditorService,
    host_allowed,
    is_loopback,
    origin_allowed,
    peer_is_local,
)
from .errors import ApiFailure
from .library import Library
from .metrics import Metrics
from .models import (
    ApiError,
    CharacterPreviewRequest,
    ChatRequest,
    CommandRequest,
    CopilotRequest,
    CreateTableRequest,
    ErrorResponse,
    GenerateRequest,
    HealthView,
    InventoryEdit,
    InvitePreviewRequest,
    JoinRequest,
    LifecycleRequest,
    LlmSettingsUpdate,
    NpcLifeRequest,
    SaveRequest,
    SayRequest,
    SheetEdit,
    TalkRequest,
    ValidateRequest,
)
from .openapi import document_bytes
from .payload import Payload
from .routes import ENDPOINTS
from .settings_store import SettingsStore
from .static import MAX_STATIC_BYTES, SECURITY_HEADERS, StaticFile, StaticSite

MAX_BODY = 64 * 1024
APIDOCS_DIR = (
    Path(__file__).parent / "apidocs"
)  # a página de referência da API (Scalar) e o seu OpenAPI
DOCS = "/docs"
MAX_WAIT = 30  # segundos de long-poll
DEFAULT_MAX_CONNECTIONS = (
    128  # conexões simultâneas (uma thread cada); o dono muda com --max-conexoes
)
JSON = "application/json"
BODY_DEADLINE = (
    20.0  # segundos para o corpo inteiro chegar; o ``timeout`` do socket vale por leitura
)
# Corpos sendo lidos ao mesmo tempo por origem: quem manda a conta-gotas não ocupa todas as conexões.
MAX_BODY_READS_PER_ORIGIN = 16
UNKNOWN_ROUTE = "unknown"  # rótulo de métrica: caminho sem rota
STATIC_ROUTE = "static"  # rótulo de métrica: arquivo do app ou da referência da API
OVER_CAPACITY = b"HTTP/1.1 503 Service Unavailable\r\nRetry-After: 5\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"
M = TypeVar("M", bound=BaseModel)

type Route = tuple[
    str, re.Pattern[str], Callable[["Handler", re.Match[str]], "tuple[int, Payload]"]
]


class ApiServer(ThreadingHTTPServer):
    """Servidor HTTP com uma thread por conexão, ligado ao serviço da mesa."""

    daemon_threads = True

    def __init__(
        self,
        address: tuple[str, int],
        service: TableService,
        static: StaticSite | None = None,
        editor: EditorService | None = None,
        *,
        accounts: AccountService | None = None,
        trust_proxy: bool = False,
        max_connections: int = 0,
        metrics: Metrics | None = None,
    ) -> None:
        if ":" in address[0]:
            self.address_family = socket.AF_INET6  # --host ::1
        super().__init__(address, Handler)
        self._max_connections = max_connections  # 0: sem teto
        self.metrics = metrics  # só com --porta-metricas; sem ele nada é contado
        self._open_connections = 0
        self._connections_lock = threading.Lock()
        self._body_reads: Counter[str] = Counter()  # origem: corpos sendo lidos agora
        # Só esta máquina alcança o servidor? ``is_loopback`` conhece "localhost"; ``peer_is_local``, o 127.0.0.0/8 inteiro.
        self.local_only = is_loopback(address[0]) or peer_is_local(address[0])
        self.service = service
        self.static = static  # o front, só com --web; sem ele a API é só JSON
        # Sempre, salvo --sem-editor; só atende a própria máquina. Sem ele, /editor/* é 404.
        self.editor = editor
        self.apidocs = StaticSite(APIDOCS_DIR)  # /docs: só da própria máquina, como o editor
        # As contas: sem ``accounts`` as rotas de conta respondem 404. ``trust_proxy``: há um proxy local na frente
        # e o anfitrião confia no ``X-Forwarded-Proto`` dele (só vale com o par TCP em loopback).
        self.account_api = (
            None
            if accounts is None
            else AccountApi(accounts, port=self.server_address[1], trust_proxy=trust_proxy)
        )
        self.direct_invites = (
            None if accounts is None else DirectInvites(service, accounts, time.time)
        )
        self.library = None if accounts is None else Library(service, time.time)

    def process_request(self, request: Any, client_address: Any) -> None:
        """Atende a conexão numa thread, ou, com o teto de conexões já cheio, recusa com 503 e fecha."""
        if not self._admit():
            if self.metrics is not None:
                self.metrics.connection_rejected()
            with contextlib.suppress(OSError):  # o cliente pode já ter ido embora
                request.sendall(OVER_CAPACITY)
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self._release()
            raise

    @contextlib.contextmanager
    def reading_body(self, origin: str) -> Iterator[None]:
        """Reserva uma leitura de corpo da origem; ``429`` se ela já tem o máximo em curso."""
        with self._connections_lock:
            if self._body_reads[origin] >= MAX_BODY_READS_PER_ORIGIN:
                raise ApiFailure(429, "busy", "pedidos demais ao mesmo tempo", retry_after=5)
            self._body_reads[origin] += 1
        try:
            yield
        finally:
            with self._connections_lock:
                self._body_reads[origin] -= 1
                if not self._body_reads[origin]:
                    del self._body_reads[origin]

    def process_request_thread(self, request: Any, client_address: Any) -> None:
        """Atende a conexão e, ao terminar, devolve a vaga dela."""
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._release()

    def _admit(self) -> bool:
        with self._connections_lock:
            if self._max_connections and self._open_connections >= self._max_connections:
                return False
            self._open_connections += 1
        if self.metrics is not None:
            self.metrics.connection_opened()
        return True

    def _release(self) -> None:
        with self._connections_lock:
            self._open_connections -= 1
        if self.metrics is not None:
            self.metrics.connection_closed()


class Handler(AccountHandlers):
    """Traduz requisições HTTP em chamadas ao serviço e as respostas em JSON ou arquivo."""

    server: ApiServer
    server_version = "devaneio"
    sys_version = ""
    timeout = 15  # segundos sem dados na conexão: cliente que some não prende a thread
    body_deadline = BODY_DEADLINE
    protocol_version = "HTTP/1.1"
    _started: float | None = None  # relógio do início do pedido, para a duração no registro
    _route = UNKNOWN_ROUTE  # o padrão da rota do pedido, para as métricas
    _body_read = False  # o corpo do pedido já foi lido? (senão, recusar exige fechar a conexão)

    # --- rotas -------------------------------------------------------------------

    def _health(self, _match: re.Match[str]) -> tuple[int, Payload]:
        self.server.service.storage.check_database()
        return 200, HealthView(status="ok")

    def _campaigns(self, _match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self.server.service.list_campaigns()

    def _create_table(self, _match: re.Match[str]) -> tuple[int, Payload]:
        session = self._cookie_session()
        local = (
            self._from_this_machine()
            and host_allowed(self.headers.get("Host"), self.server.server_address[1])
        )  # o ``Host`` conta: um nome de fora apontado para o loopback (DNS rebinding) não é esta máquina
        if session is None and not local:
            # Servidor exposto: só conta cria mesa (o token de convidado ou de mesa não vale aqui). A própria
            # máquina, que o editor também atende, joga sem conta; o proxy e o túnel não contam como ela.
            raise ApiFailure(
                401, "sign_in_required", "criar uma mesa fora desta máquina exige entrar numa conta"
            )
        request = self._read_json(
            CreateTableRequest
        )  # depois da conta: anônimo de fora não chega a ler o corpo
        account_id = None if session is None else session.account_id
        return 201, self.server.service.create_table(request, account_id=account_id)

    def _get_table(self, match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self.server.service.get_table(match.group(1), self._credential())

    def _get_campaign(self, match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self.server.service.get_campaign(match.group(1), self._credential())

    def _get_book(self, match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self.server.service.get_book(match.group(1), self._credential())

    def _get_conversation(self, match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self.server.service.get_conversation(
            match.group(1), self._credential(), match.group(2)
        )

    def _get_rules(self, match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self.server.service.get_rules(match.group(1), self._credential())

    def _preview_invite(self, match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(InvitePreviewRequest)
        return 200, self.server.service.preview_invite(match.group(1), request)

    def _join_table(self, match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(JoinRequest)
        session = self._cookie_session()
        account_id = None if session is None else session.account_id
        return 201, self.server.service.join_table(match.group(1), request, account_id=account_id)

    def _command(self, match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(CommandRequest)
        return 200, self.server.service.run_command(match.group(1), self._credential(), request)

    def _lifecycle(self, match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(LifecycleRequest)
        return 200, self.server.service.set_phase(match.group(1), self._credential(), request)

    def _edit_sheet(self, match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(SheetEdit)
        return 200, self.server.service.edit_sheet(
            match.group(1), self._credential(), match.group(2), request
        )

    def _edit_inventory(self, match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(InventoryEdit)
        return 200, self.server.service.edit_inventory(
            match.group(1), self._credential(), match.group(2), request
        )

    def _preview_character(self, match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(CharacterPreviewRequest)
        return 200, self.server.service.preview_character(
            match.group(1), self._credential(), request
        )

    def _say(self, match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(SayRequest)
        return 200, self.server.service.say(match.group(1), self._credential(), request)

    def _talk(self, match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(TalkRequest)
        return 200, self.server.service.talk(match.group(1), self._credential(), request)

    def _post_chat(self, match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(ChatRequest)
        return 201, self.server.service.post_chat(match.group(1), self._credential(), request)

    def _get_chat(self, match: re.Match[str]) -> tuple[int, Payload]:
        since = self._query_int("since", default=0, max_digits=16)
        return 200, self.server.service.get_chat(match.group(1), self._credential(), since)

    def _copilot(self, match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(CopilotRequest)
        return 200, self.server.service.copilot(match.group(1), self._credential(), request)

    def _get_events(self, match: re.Match[str]) -> tuple[int, Payload]:
        since = self._query_int("since", default=0)
        since_talk = self._query_int("since_talk", default=0, max_digits=16)
        since_chat = self._query_int("since_chat", default=-1, max_digits=16)
        since_speaking = self._query_text("since_speaking", max_length=64)
        since_draft = self._query_int("since_draft", default=-1, max_digits=16)
        wait = self._query_int("wait", default=0)
        if wait > MAX_WAIT:
            raise ApiFailure(400, "bad_request", f"'wait' vai de 0 a {MAX_WAIT} segundos")
        return 200, self.server.service.get_events(
            match.group(1),
            self._credential(),
            since,
            wait=wait,
            since_talk=since_talk,
            since_chat=None if since_chat < 0 else since_chat,
            since_speaking=since_speaking,
            since_draft=None if since_draft < 0 else since_draft,
        )

    # --- editor (só da própria máquina) -------------------------------------------

    def _editor(self) -> EditorService:
        editor = self.server.editor
        if editor is None:
            raise ApiFailure(404, "not_found", f"rota desconhecida: {urlsplit(self.path).path}")
        return editor

    def _editor_campaigns(self, _match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self._editor().list_campaigns()

    def _editor_get(self, match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self._editor().get_campaign(match.group(1))

    def _editor_validate(self, _match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(ValidateRequest, limit=MAX_EDITOR_BODY)
        return 200, self._editor().validate(request.campaign)

    def _editor_generate(self, _match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(GenerateRequest, limit=MAX_EDITOR_BODY)
        return 200, self._editor().generate(request)

    def _editor_create(self, _match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(SaveRequest, limit=MAX_EDITOR_BODY)
        return 201, self._editor().create(request.campaign)

    def _editor_update(self, match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(SaveRequest, limit=MAX_EDITOR_BODY)
        return 200, self._editor().update(match.group(1), request.campaign)

    def _editor_systems(self, _match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self._editor().systems()

    def _editor_system(self, match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self._editor().system(match.group(1))

    def _editor_preview(self, _match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(ValidateRequest, limit=MAX_EDITOR_BODY)
        return 200, self._editor().preview(request.campaign)

    def _editor_npc_life(self, _match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(NpcLifeRequest, limit=MAX_EDITOR_BODY)
        return 200, self._editor().npc_life(request)

    def _editor_settings(self) -> SettingsStore:
        settings = self._editor().settings
        if settings is None:
            raise ApiFailure(404, "not_found", f"rota desconhecida: {urlsplit(self.path).path}")
        return settings

    def _editor_llm_get(self, _match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self._editor_settings().view()

    def _editor_llm_put(self, _match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(LlmSettingsUpdate)
        return 200, self._editor_settings().save(request)

    def _editor_llm_clear(self, _match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self._editor_settings().clear()

    def _editor_llm_clear_key(self, _match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self._editor_settings().clear_key()

    def _editor_llm_test(self, _match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self._editor_settings().test()

    def _declares_body(self) -> bool:
        """O pedido anunciou um corpo?"""
        lengths = self.headers.get_all("Content-Length") or []
        return (
            "Transfer-Encoding" in self.headers  # ``get`` só olharia o primeiro, que pode vir vazio
            or len(lengths) > 1  # repetido: a mesma recusa do ``_declared_length``
            or any(v.strip(" \t") not in ("", "0") for v in lengths)
        )

    def _editor_tables(self, match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self._editor().tables.list_for(match.group(1))

    def _editor_archive_table(self, match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self._editor().tables.archive(match.group(1))

    def _editor_archived_tables(self, match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self._editor().tables.list_archived(match.group(1))

    def _editor_restore_table(self, match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self._editor().tables.restore(match.group(1))

    def _editor_purge_table(self, match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self._editor().tables.purge(match.group(1))

    def _editor_table_history(self, match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self._editor().tables.history(match.group(1))

    def _editor_host_access(self, match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self._editor().tables.host_access(match.group(1))

    # Preenchida logo após a classe, a partir de ``routes.ENDPOINTS``: a tabela é a única lista das rotas.
    ROUTES: ClassVar[tuple[Route, ...]] = ()

    # --- despacho ----------------------------------------------------------------

    def do_GET(self) -> None:
        """Trata GET: rota da API ou arquivo do app."""
        self._dispatch("GET")

    def do_POST(self) -> None:
        """Trata POST: rota da API; corpo sempre JSON."""
        self._dispatch("POST")

    # Métodos sem rota respondem em JSON (405/404) em vez do HTML da stdlib.
    def do_PUT(self) -> None:
        """Trata PUT: a ficha do personagem e o editor; o resto é 405 em JSON."""
        self._dispatch("PUT")

    def do_PATCH(self) -> None:
        """405 em JSON: a API não tem rota PATCH."""
        self._dispatch("PATCH")

    def do_DELETE(self) -> None:
        """Trata DELETE: só o editor encerra mesas; o resto é 405 em JSON."""
        self._dispatch("DELETE")

    def do_HEAD(self) -> None:
        """Trata HEAD: só arquivos do app respondem, sem corpo."""
        self._dispatch("HEAD")

    def do_OPTIONS(self) -> None:
        """405 em JSON: não há CORS, porque o app vem da mesma origem."""
        self._dispatch("OPTIONS")

    def _dispatch(self, method: str) -> None:
        path = urlsplit(self.path).path
        self._body_read = False
        self._connection = None
        self._set_cookie = None
        self._started = time.perf_counter()
        self._route = UNKNOWN_ROUTE
        try:
            self._guard_local(method, path)
            found_route = None
            path_known = False
            for route_method, pattern, handler in self.ROUTES:
                match = pattern.match(path)
                if match is None:
                    continue
                path_known = True  # a rota existe, talvez para outro método
                if route_method == method:
                    found_route = (handler, match)
                    self._route = ROUTE_NAMES[pattern.pattern]
                    break
            if path_known and found_route is None:
                raise ApiFailure(405, "method_not_allowed", f"{method} não vale para {path}")
            if found_route is not None:
                handler, match = found_route
                status, payload = handler(self, match)
            else:
                # A API vem sempre antes: só o que nenhuma rota de API reconhece pode ser arquivo.
                raw = self.path.split("?", 1)[
                    0
                ]  # sem urlsplit: ``//x`` não vira "host x" e some o ``//``
                if self._send_docs(method, raw):
                    self._route = STATIC_ROUTE
                    return
                site = self.server.static
                found = site.lookup(raw) if site and method in ("GET", "HEAD") else None
                if found is None:
                    raise ApiFailure(404, "not_found", f"rota desconhecida: {path}")
                self._route = STATIC_ROUTE
                self._send_file(found, head_only=method == "HEAD")
                return
        except ApiFailure as exc:
            if method not in ("GET", "HEAD") and not self._body_read:
                self.close_connection = (
                    True  # recusou sem ler o corpo: os bytes não podem virar outra requisição
                )
            self._send_error(exc.status, exc.code, exc.message, exc.retry_after)
            return
        except Exception:  # noqa: BLE001 — fronteira do handler HTTP: 500 genérico, traceback no stderr
            sys.stderr.write(f"\nERRO interno em {printable(method)} {printable(path)}\n")
            traceback.print_exc(file=sys.stderr)
            sys.stderr.write("\n")
            self._send_error(500, "internal", "erro interno")
            return
        self._send(status, payload)

    def _guard_local(self, method: str, path: str) -> None:
        """``/editor/*`` e ``/docs/*`` só existem para pedidos de dentro desta máquina (rule 05, item 25).

        Em ``/editor/*``, tudo precisa valer, e o que falha em quem nem devia saber do editor é ``404``: o
        servidor tem o editor (sem ``--sem-editor``), a conexão vem de loopback e não passou por proxy ou túnel
        (cabeçalhos de encaminhamento). Daí, ``403`` se o ``Host`` não for um nome local com a porta do
        servidor (DNS rebinding) ou, num pedido que muda algo, se o ``Origin`` que vier não for o próprio
        servidor (CSRF). Um front servido de outra origem (dev server) precisa de proxy.

        Fora do editor a guarda só vale quando o servidor escuta em loopback (o padrão): aí o ``Host`` também
        precisa ser local em toda requisição. Escutando na rede, o ``Host`` é o da rede, e os jogadores entram.
        """
        editor = self.server.editor
        if path == "/editor" or path.startswith("/editor/"):
            if editor is None or not self._from_this_machine():
                raise ApiFailure(404, "not_found", f"rota desconhecida: {path}")
        elif path == DOCS or path.startswith(f"{DOCS}/"):
            if not self._from_this_machine():
                raise ApiFailure(404, "not_found", f"rota desconhecida: {path}")
        elif editor is None or not self.server.local_only:
            return
        host = self.headers.get("Host")
        refused: ApiFailure | None = None
        if not host_allowed(host, self.server.server_address[1]):
            refused = ApiFailure(403, "host_not_allowed", "o editor só responde em localhost")
        elif method not in ("GET", "HEAD") and not origin_allowed(self.headers.get("Origin"), host):
            refused = ApiFailure(403, "origin_not_allowed", "origem não permitida")
        if refused is not None:
            self.close_connection = (
                True  # o corpo não foi lido: fecha, ou os bytes viram a próxima requisição
            )
            raise refused

    def _from_this_machine(self) -> bool:
        """A conexão vem de loopback e não passou por proxy ou túnel."""
        if any(self.headers.get(name) is not None for name in FORWARDING_HEADERS):
            return False
        return peer_is_local(self.client_address[0])

    def _send_docs(self, method: str, raw: str) -> bool:
        """Entrega a página de referência (``/docs``) e o seu OpenAPI; ``False`` se o caminho não é dela.

        A guarda já limitou ``/docs/*`` à própria máquina. O resto do caminho passa pelo mesmo confinamento
        dos arquivos do app (``StaticSite``), então só os arquivos listados da pasta saem daqui.
        """
        if raw != DOCS and not raw.startswith(f"{DOCS}/"):
            return False
        if method not in ("GET", "HEAD"):
            return False
        inner = raw[len(DOCS) :] or "/"
        if inner == "/openapi.json":
            self._send_bytes(200, document_bytes())
            return True
        found = self.server.apidocs.lookup(inner)
        if found is None:
            return False
        self._send_file(found, head_only=method == "HEAD")
        return True

    # --- leitura -----------------------------------------------------------------

    def _query_int(self, name: str, *, default: int, max_digits: int = 9) -> int:
        values = parse_qs(urlsplit(self.path).query).get(name)
        if not values:
            return default
        raw = values[0]
        if len(values) > 1 or not (raw.isascii() and raw.isdigit()) or len(raw) > max_digits:
            raise ApiFailure(400, "bad_request", f"'{name}' precisa ser um inteiro não negativo")
        return int(raw)

    def _query_text(self, name: str, *, max_length: int) -> str | None:
        """Um parâmetro de texto (vazio vale); ``None`` se não veio."""
        values = parse_qs(urlsplit(self.path).query, keep_blank_values=True).get(name)
        if not values:
            return None
        if len(values) > 1 or len(values[0]) > max_length:
            raise ApiFailure(400, "bad_request", f"'{name}' é um texto de até {max_length} letras")
        return values[0]

    def _read_json(self, model: type[M], *, limit: int = MAX_BODY) -> M:
        try:
            length = self._declared_length(limit)
        except ApiFailure:
            # Corpo recusado sem ler: fecha a conexão, ou os bytes viram a próxima requisição.
            self.close_connection = True
            raise
        api = self.server.account_api
        origin = (
            self.client_address[0]
            if api is None
            else api.connection(self.client_address[0], self.headers).origin
        )
        try:
            with self.server.reading_body(origin):
                body = self._receive(length)
            self._body_read = True
        except (TimeoutError, ConnectionError):
            # Cliente mandou menos do que anunciou e sumiu: nada a responder, só fechar.
            self.close_connection = True
            raise ApiFailure(408, "request_timeout", "corpo incompleto") from None
        try:
            return model.model_validate_json(body)
        except ValidationError as exc:
            problems = "; ".join(
                f"{'.'.join(str(p) for p in e['loc']) or 'corpo'}: {e['msg']}" for e in exc.errors()
            )
            raise ApiFailure(400, "bad_request", f"corpo inválido: {problems}") from None

    def _receive(self, length: int) -> bytes:
        """O corpo anunciado, com prazo para o todo; menos bytes só se o cliente encerrar o envio."""
        deadline = time.monotonic() + self.body_deadline
        received = bytearray()
        while len(received) < length:
            left = deadline - time.monotonic()
            if left <= 0:
                raise TimeoutError
            self.connection.settimeout(min(self.timeout, left))
            chunk = self.rfile.read1(length - len(received))
            if not chunk:
                break
            received += chunk
        self.connection.settimeout(self.timeout)
        return bytes(received)

    def _declared_length(self, limit: int) -> int:
        if self.headers.get("Transfer-Encoding"):
            raise ApiFailure(
                400, "bad_request", "Transfer-Encoding não é aceito; envie Content-Length"
            )
        lengths = self.headers.get_all("Content-Length") or []
        if len(lengths) > 1:
            raise ApiFailure(400, "bad_request", "Content-Length repetido")
        raw_length = lengths[0].strip() if lengths else ""
        # isascii: str.isdigit aceita dígitos Unicode que int() recusa.
        if not (raw_length.isascii() and raw_length.isdigit()):
            raise ApiFailure(411, "length_required", "Content-Length ausente ou inválido")
        length = int(raw_length)
        if length > limit:
            raise ApiFailure(413, "payload_too_large", f"corpo acima de {limit} bytes")
        content_type = self.headers.get("Content-Type", "").split(";")[0].strip().lower()
        if content_type != JSON:
            raise ApiFailure(415, "unsupported_media_type", f"Content-Type precisa ser {JSON}")
        return length

    # --- escrita -----------------------------------------------------------------

    def _send(self, status: int, payload: Payload) -> None:
        if isinstance(payload, BaseModel):
            text = payload.model_dump_json()
        else:
            text = json.dumps([m.model_dump(mode="json") for m in payload], ensure_ascii=False)
        self._send_bytes(status, text.encode("utf-8"))

    def _send_error(
        self, status: int, code: str, message: str, retry_after: int | None = None
    ) -> None:
        body = ErrorResponse(error=ApiError(code=code, message=message))
        extra = {} if retry_after is None else {"Retry-After": str(retry_after)}
        self._send_bytes(status, body.model_dump_json().encode("utf-8"), extra)

    def _send_bytes(self, status: int, body: bytes, extra: dict[str, str] | None = None) -> None:
        self._respond(
            status,
            body,
            {
                "Content-Type": f"{JSON}; charset=utf-8",
                "Cache-Control": "no-store",
                "X-Content-Type-Options": SECURITY_HEADERS["X-Content-Type-Options"],
                **({} if self._set_cookie is None else {"Set-Cookie": self._set_cookie}),
                **(extra or {}),
            },
        )

    def _send_file(self, found: StaticFile, *, head_only: bool) -> None:
        body = b""
        if not head_only:  # HEAD só precisa do tamanho que o lookup já mediu
            try:
                with found.path.open("rb") as handle:
                    body = handle.read(MAX_STATIC_BYTES + 1)  # o teto vale para o que foi lido
            except OSError:  # sumiu entre o lookup e a leitura
                raise ApiFailure(404, "not_found", "arquivo não encontrado") from None
            if len(body) > MAX_STATIC_BYTES:
                raise ApiFailure(404, "not_found", "arquivo não encontrado")
        self._respond(
            200,
            body,
            {
                "Content-Type": found.content_type,
                "Cache-Control": found.cache_control,
                **SECURITY_HEADERS,
            },
            head_only=head_only,
            length=found.size if head_only else None,
        )

    def _respond(
        self,
        status: int,
        body: bytes,
        headers: dict[str, str],
        *,
        head_only: bool = False,
        length: int | None = None,
    ) -> None:
        # HEAD leva os mesmos cabeçalhos (Content-Length inclusive) e nenhum corpo.
        head_only = head_only or self.command == "HEAD"
        # Toda resposta passa por aqui. Corpo que ninguém leu, em qualquer método e status, fecha a conexão: os
        # bytes virariam o próximo pedido, sem os cabeçalhos do proxy e passando por "desta máquina". Um cabeçalho
        # malformado também: a stdlib para de ler ali, e um Content-Length depois dele passaria despercebido.
        malformed = (
            self.headers.defects or self.headers.get_payload()
        )  # sobra de cabeçalhos que não foi lida
        if malformed or (not self._body_read and self._declares_body()):
            self.close_connection = True
        try:
            self.send_response(status)
            for name, value in headers.items():
                self.send_header(name, value)
            self.send_header("Content-Length", str(len(body) if length is None else length))
            if self.close_connection:
                self.send_header("Connection", "close")
            self.end_headers()
            if not head_only:
                self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            # O cliente foi embora no meio da resposta: nada a fazer além de não derrubar a thread.
            self.close_connection = True

    # --- log ---------------------------------------------------------------------

    def log_request(self, code: int | str = "-", _size: int | str = "-") -> None:
        """Registra uma linha por pedido: hora, método, rota, status e duração.

        Nunca cabeçalho, corpo nem query string.
        """
        elapsed = None if self._started is None else time.perf_counter() - self._started
        metrics = self.server.metrics
        if metrics is not None and elapsed is not None and str(code).isdigit():
            metrics.observe_request(self._route, self.command, int(code), elapsed)
        line = access_line(
            when=datetime.now(),
            client=self.address_string(),
            method=self.command,
            path=urlsplit(self.path).path,
            status=code,
            seconds=elapsed,
            color=use_color(sys.stderr),
        )
        sys.stderr.write(line + "\n")

    def log_message(self, format: str, *args: object) -> None:
        """Escreve avisos do próprio ``http.server`` (pedido malformado, por exemplo) no erro padrão."""
        sys.stderr.write(f"{self.address_string()} {printable(format % args)}\n")


# O padrão de cada rota, para rotular as métricas sem o caminho real (que pode carregar ids).
ROUTE_NAMES = {e.pattern.pattern: e.path for e in ENDPOINTS}
Handler.ROUTES = tuple((e.method, e.pattern, getattr(Handler, e.handler)) for e in ENDPOINTS)


def make_server(
    host: str,
    port: int,
    service: TableService,
    static: StaticSite | None = None,
    editor: EditorService | None = None,
    *,
    accounts: AccountService | None = None,
    trust_proxy: bool = False,
    max_connections: int = 0,
    metrics: Metrics | None = None,
) -> ApiServer:
    """Cria o servidor HTTP, sem iniciá-lo.

    ``max_connections`` é o teto de conexões simultâneas (0: sem teto); ``metrics``, o registro que conta os pedidos.
    """
    return ApiServer(
        (host, port),
        service,
        static,
        editor,
        accounts=accounts,
        trust_proxy=trust_proxy,
        max_connections=max_connections,
        metrics=metrics,
    )
