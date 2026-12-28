"""As proteções da camada HTTP: esperas, corpo, conexões, guarda de lugar e encerramento."""

import http.client
import json
import signal
import socket
import subprocess
import sys
import threading
import time
from itertools import count
from pathlib import Path

import pytest

from conftest import CAMPAIGN_PATH, make_storage, open_for_play
from devaneio.server import Catalog, TableService
from devaneio.server.accounts import AccountService
from devaneio.server.cookies import cookie_name
from devaneio.server.editor import EditorService
from devaneio.server.http.body import MAX_BODY
from devaneio.server.http.serving import make_server
from devaneio.server.models import CampaignSummary, CreateTableRequest, InvitePreviewRequest
from devaneio.server.storage import MAX_WAITERS

NEW_TABLE = {"campaign_id": "sombra-do-vale", "host_name": "Ana", "seed": 7}


class Site:
    """Um servidor no ar e o que os testes pedem a ele."""

    def __init__(self, folder, **options):
        storage = make_storage(folder, max_tables=10)
        catalog = Catalog(CAMPAIGN_PATH.parent)
        tokens = count(1)
        self.service = TableService(catalog, storage, token_source=lambda: f"token-{next(tokens)}")
        self.accounts = AccountService(storage.database, clock=time.time)
        self.server = make_server(
            "127.0.0.1",
            0,
            self.service,
            None,
            EditorService(catalog, storage),
            accounts=self.accounts,
            **options,
        )
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def call(self, method, path, body=None, headers=None, raw=None):
        data = raw if raw is not None or body is None else json.dumps(body).encode()
        sent = {"Host": f"localhost:{self.port}", **(headers or {})}
        if data is not None:
            sent = {"Content-Type": "application/json", **sent}
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        try:
            conn.request(method, path, data, sent)
            response = conn.getresponse()
            return response.status, json.loads(response.read()), response.headers
        finally:
            conn.close()

    def raw(self, sent, *, timeout=5):
        """Manda os bytes e devolve o que voltar até o servidor fechar."""
        received = b""
        with socket.create_connection(("127.0.0.1", self.port), timeout=timeout) as conn:
            conn.sendall(sent)
            while chunk := conn.recv(65536):
                received += chunk
        return received

    def new_table(self):
        created = self.service.create_table(CreateTableRequest(**NEW_TABLE))
        open_for_play(self.service, created.table_id)
        return created

    def close(self):
        self.server.shutdown()
        self.server.server_close()


@pytest.fixture
def start(tmp_path):
    sites = []

    def build(**options):
        sites.append(Site(tmp_path / f"mesas-{len(sites)}", **options))
        return sites[-1]

    yield build
    for site in sites:
        site.close()


@pytest.fixture
def site(start):
    return start()


def code(answer):
    status, body, _ = answer
    return status, body["error"]["code"]


def test_waiting_readers_do_not_take_the_threads_of_the_other_routes(site):
    waits = []
    for _ in range(3):  # 48 esperas: mais que as 40 threads que o FastAPI traz por padrão
        table = site.new_table()
        seen = site.service.get_table(table.table_id, table.host_token).revision
        path = f"/tables/{table.table_id}/events?since={seen}&wait=3"
        auth = {"Authorization": f"Bearer {table.host_token}"}
        waits += [
            threading.Thread(target=site.call, args=("GET", path, None, auth))
            for _ in range(MAX_WAITERS)
        ]
    for wait in waits:
        wait.start()
    time.sleep(1)
    started = time.monotonic()

    status, _, _ = site.call("GET", "/health")

    elapsed = time.monotonic() - started
    still_waiting = sum(wait.is_alive() for wait in waits)
    for wait in waits:
        wait.join()
    assert status == 200
    assert elapsed < 1
    assert still_waiting == len(waits)


def reader(site, table, *, wait):
    """Uma conexão crua esperando eventos novos da mesa."""
    seen = site.service.get_table(table.table_id, table.host_token).revision
    conn = socket.create_connection(("127.0.0.1", site.port), timeout=10)
    conn.sendall(
        f"GET /tables/{table.table_id}/events?since={seen}&wait={wait} HTTP/1.1\r\n"
        f"Host: localhost:{site.port}\r\nAuthorization: Bearer {table.host_token}\r\n\r\n".encode()
    )
    return conn


def free_places(site, table):
    """Quantas esperas ainda cabem na mesa."""
    storage = site.service.storage
    taken = 0
    while storage.enter_wait(table.table_id):
        taken += 1
    for _ in range(taken):
        storage.leave_wait(table.table_id)
    return taken


def until(condition, *, within=3):
    deadline = time.monotonic() + within
    while not condition():
        if time.monotonic() > deadline:
            pytest.fail("a condição não chegou a tempo")
        time.sleep(0.02)


def test_a_reader_that_leaves_gives_its_place_and_thread_back(start):
    site = start(max_connections=20)
    table = site.new_table()
    readers = [reader(site, table, wait=30) for _ in range(MAX_WAITERS)]
    until(lambda: free_places(site, table) == 0)

    for conn in readers:
        conn.close()

    until(lambda: free_places(site, table) == MAX_WAITERS)
    assert site.call("GET", "/health")[0] == 200


def test_stopping_the_server_answers_the_readers_at_once(start):
    site = start()
    table = site.new_table()
    with reader(site, table, wait=30) as conn:
        until(lambda: free_places(site, table) == MAX_WAITERS - 1)
        started = time.monotonic()
        site.server.shutdown()
        elapsed = time.monotonic() - started
        answer = conn.recv(65536)

    assert elapsed < 2
    assert answer.startswith(b"HTTP/1.1 200")


PROCESS = """
import sys, threading, time
from pathlib import Path
sys.path.insert(0, "tests")
from conftest import CAMPAIGN_PATH, make_storage
from devaneio.server import Catalog, TableService
from devaneio.server.http.serving import make_server
service = TableService(Catalog(CAMPAIGN_PATH.parent), make_storage(Path(sys.argv[1]), max_tables=1))
service.list_campaigns = lambda: time.sleep(60)  # um pedido que demora, como uma chamada ao LLM
server = make_server("127.0.0.1", 0, service)
print(server.server_address[1], flush=True)
try:
    server.serve_forever()
except KeyboardInterrupt:
    print("encerrou", flush=True)
"""


def test_the_process_ends_on_ctrl_c_even_with_a_slow_request(tmp_path):
    with subprocess.Popen(
        [sys.executable, "-c", PROCESS, str(tmp_path / "m")],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        cwd=Path(__file__).parent.parent,
    ) as process:
        port = int(process.stdout.readline())
        with socket.create_connection(("127.0.0.1", port), timeout=5) as conn:
            conn.sendall(b"GET /campaigns HTTP/1.1\r\nHost: x\r\n\r\n")
            time.sleep(0.5)
            process.send_signal(signal.SIGINT)
            out, err = process.communicate(timeout=10)
            answer = conn.recv(65536)

    assert "encerrou" in out
    assert process.returncode == 0
    assert "Traceback" not in err
    assert answer.startswith(b"HTTP/1.1 503")
    assert b'"code":"busy"' in answer


def test_a_loop_that_dies_raises_instead_of_looking_like_a_normal_stop(tmp_path, monkeypatch):
    async def broken(*_args, **_kwargs):
        raise OSError("sem descritores")

    service = TableService(
        Catalog(CAMPAIGN_PATH.parent), make_storage(tmp_path / "m", max_tables=1)
    )
    server = make_server("127.0.0.1", 0, service)
    monkeypatch.setattr("uvicorn.Server.startup", broken)
    try:
        with pytest.raises(OSError, match="sem descritores"):
            server.serve_forever()
    finally:
        server.server_close()


def test_a_body_full_of_errors_is_checked_off_the_loop_and_answered_short(site, monkeypatch):
    threads = []
    validate = InvitePreviewRequest.model_validate_json

    def spy(body):
        threads.append(threading.current_thread().name)
        return validate(body)

    monkeypatch.setattr(InvitePreviewRequest, "model_validate_json", spy)
    body = json.dumps({f"campo{i}": 1 for i in range(4000)}).encode()

    status, refused, _ = site.call("POST", f"/tables/{'0' * 16}/preview", raw=body)

    assert (status, refused["error"]["code"]) == (400, "bad_request")
    assert len(refused["error"]["message"]) < 1000
    assert len(threads) == 1
    assert threads != ["http"]  # a thread do laço, que atende todos os outros


def test_an_anonymous_outsider_is_refused_before_sending_the_body(start):
    site = start(trust_proxy=True)
    head = (
        f"POST /tables HTTP/1.1\r\nHost: localhost:{site.port}\r\nX-Forwarded-For: 10.0.0.1\r\n"
        "Content-Type: application/json\r\nContent-Length: 100\r\n\r\n"
    )

    answer = site.raw(head.encode())  # o corpo nunca vai

    assert answer.startswith(b"HTTP/1.1 401")
    assert b"sign_in_required" in answer
    assert b"connection: close" in answer.lower()


def test_a_forwarded_request_is_never_this_machine(start):
    site = start(trust_proxy=True)

    assert code(site.call("POST", "/tables", NEW_TABLE, {"X-Forwarded-For": "127.0.0.1"})) == (
        401,
        "sign_in_required",
    )
    refused = site.call(
        "POST", "/editor/validate", {"campaign": {}}, {"X-Forwarded-For": "127.0.0.1"}
    )
    assert code(refused) == (404, "not_found")


def test_this_machine_creates_a_table_without_an_account(site):
    status, created, headers = site.call("POST", "/tables", NEW_TABLE)

    assert status == 201
    assert created["table_id"]
    assert headers["Cache-Control"] == "no-store"
    assert headers["X-Content-Type-Options"] == "nosniff"


@pytest.mark.parametrize(
    ("raw", "headers", "expected"),
    [
        (b"{}", {}, (400, "bad_request")),
        (b"{", {}, (400, "bad_request")),
        (b"[" * 50_000, {}, (400, "bad_request")),
        (b'{"campaign_id":"a","host_name":"\\ud800"}', {}, (400, "bad_request")),
        (b"{}", {"Content-Type": "text/plain"}, (415, "unsupported_media_type")),
        (b" " * (MAX_BODY + 1), {}, (413, "payload_too_large")),
        (b"{}", {"Transfer-Encoding": "chunked"}, (400, "bad_request")),
    ],
)
def test_a_bad_body_keeps_the_error_shape(site, raw, headers, expected):
    assert code(site.call("POST", "/tables", raw=raw, headers=headers)) == expected


def test_a_malformed_request_is_answered_in_json(site):
    answer = site.raw(b"GET /health HTTP/1.1\r\nHost: x\r\nContent-Length : 2\r\n\r\n{}")

    assert answer.startswith(b"HTTP/1.1 400")
    assert b'"code":"bad_request"' in answer


@pytest.mark.parametrize(
    "query",
    ["wait=31", "wait=-1", "wait=1&wait=2", "since=x", "since=1.0", "since=%2B5", "since=1_0"],
)
def test_the_events_query_is_checked(site, query):
    table = site.new_table()
    auth = {"Authorization": f"Bearer {table.host_token}"}

    answer = site.call("GET", f"/tables/{table.table_id}/events?{query}", headers=auth)

    assert code(answer) == (400, "bad_request")


@pytest.mark.parametrize("sent", [b"", b"GET /health HTTP/1.1\r\nHo"])
def test_a_header_that_never_ends_loses_the_connection(start, sent):
    site = start(idle=0.5)

    started = time.monotonic()

    assert site.raw(sent) == b""
    assert time.monotonic() - started < 3


def test_over_the_connection_limit_the_answer_is_503(start):
    site = start(max_connections=1)
    with socket.create_connection(("127.0.0.1", site.port), timeout=5):
        time.sleep(0.2)
        answer = site.raw(b"GET /health HTTP/1.1\r\nHost: x\r\n\r\n")

    assert answer.startswith(b"HTTP/1.1 503")
    assert b"Retry-After:" in answer


@pytest.mark.parametrize("path", ["/editor/validate", "/%65ditor/validate"])
def test_the_editor_needs_a_local_host_and_its_own_origin(site, path):
    body = {"campaign": {}}

    assert code(site.call("POST", path, body, {"Host": f"evil.example:{site.port}"})) == (
        403,
        "host_not_allowed",
    )
    assert code(site.call("POST", path, body, {"Origin": "http://evil.example"})) == (
        403,
        "origin_not_allowed",
    )
    assert site.call("POST", path, body)[0] == 200


def test_a_crash_is_a_generic_500_with_the_cause_only_in_the_log(site, monkeypatch, capsys):
    def boom():
        raise RuntimeError("SEGREDO")

    monkeypatch.setattr(site.service, "list_campaigns", boom)

    status, body, headers = site.call("GET", "/campaigns")

    assert (status, body["error"]) == (500, {"code": "internal", "message": "erro interno"})
    assert headers["Cache-Control"] == "no-store"
    assert "SEGREDO" in capsys.readouterr().err


def test_an_account_session_creates_the_table_and_reads_its_events(site):
    started = site.accounts.signup(
        "ana", "Ana", "senha bem longa", origin="127.0.0.1", local=True, signup_code=None, label="x"
    )
    cookie = {"Cookie": f"{cookie_name(site.port)}={started.token}"}

    assert code(site.call("POST", "/tables", NEW_TABLE, cookie)) == (403, "csrf")
    status, created, _ = site.call("POST", "/tables", NEW_TABLE, {**cookie, "X-Devaneio": "1"})
    assert status == 201
    status, _, _ = site.call("GET", f"/tables/{created['table_id']}/events", headers=cookie)
    assert status == 200


def test_a_client_that_does_not_read_the_answer_loses_the_connection(start, monkeypatch):
    site = start(idle=0.5)
    huge = CampaignSummary(id="grande", title="Grande", premise="x" * 20_000_000)
    monkeypatch.setattr(site.service, "list_campaigns", lambda: [huge])
    received = 0
    with socket.create_connection(("127.0.0.1", site.port), timeout=5) as conn:
        conn.sendall(f"GET /campaigns HTTP/1.1\r\nHost: localhost:{site.port}\r\n\r\n".encode())
        time.sleep(1.5)
        try:
            while chunk := conn.recv(1 << 20):
                received += len(chunk)
        except ConnectionResetError:
            pass

    assert 0 < received < 20_000_000


@pytest.mark.parametrize(
    ("method", "path", "expected"),
    [
        ("GET", "/nada", (404, "not_found")),
        ("GET", "/health/", (404, "not_found")),
        ("DELETE", "/campaigns", (405, "method_not_allowed")),
        ("OPTIONS", "/campaigns", (405, "method_not_allowed")),
    ],
)
def test_a_request_without_a_route_keeps_the_error_shape(site, method, path, expected):
    assert code(site.call(method, path)) == expected


def test_no_size_of_unread_leftover_holds_a_connection(start, monkeypatch):
    """Tamanhos em escada: algum deixa no servidor uma sobra pequena, que o uvicorn sozinho não notaria."""
    places = 60
    site = start(idle=0.5, max_connections=places)
    sizes = count(1)
    monkeypatch.setattr(
        site.service,
        "list_campaigns",
        lambda: [CampaignSummary(id="a", title="A", premise="x" * 32_000 * next(sizes))],
    )
    ask = f"GET /campaigns HTTP/1.1\r\nHost: localhost:{site.port}\r\n\r\n".encode()
    silent = []
    for _ in range(places):  # pedem e nunca leem
        conn = socket.socket()
        conn.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 2048)
        conn.connect(("127.0.0.1", site.port))
        conn.sendall(ask)
        silent.append(conn)
    time.sleep(3)

    others = [socket.create_connection(("127.0.0.1", site.port)) for _ in range(places - 1)]
    try:
        answer = site.raw(ask.replace(b"/campaigns", b"/health"))
    finally:
        for conn in (*silent, *others):
            conn.close()

    assert answer.startswith(b"HTTP/1.1 200")  # a última vaga: nenhuma ficou presa


def test_a_malformed_chunk_leaves_no_traceback(site, monkeypatch, caplog):
    answered = threading.Event()

    def slow():
        time.sleep(0.3)  # o pedaço ruim chega com a rota ainda em curso
        answered.set()
        return []

    monkeypatch.setattr(site.service, "list_campaigns", slow)
    with socket.create_connection(("127.0.0.1", site.port), timeout=5) as conn:
        conn.sendall(
            f"GET /campaigns HTTP/1.1\r\nHost: localhost:{site.port}\r\n"
            "Transfer-Encoding: chunked\r\n\r\nzz\r\n".encode()
        )
        answer = conn.recv(65536)
        answered.wait(3)
        time.sleep(0.3)  # segue conectado: a falha, se houvesse, seria registrada agora

    assert answer.count(b"HTTP/1.1 ") == 1
    assert "Traceback" not in caplog.text


@pytest.mark.skipif(not socket.has_dualstack_ipv6(), reason="máquina sem IPv6 e IPv4 juntos")
def test_listening_on_every_ipv6_address_also_answers_ipv4(tmp_path):
    service = TableService(
        Catalog(CAMPAIGN_PATH.parent), make_storage(tmp_path / "m", max_tables=1)
    )
    server = make_server("::", 0, service)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        socket.create_connection(("127.0.0.1", server.server_address[1]), timeout=5).close()
    finally:
        server.shutdown()
        server.server_close()
