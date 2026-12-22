"""Corpo a conta-gotas não segura o servidor: prazo total e poucas leituras ao mesmo tempo por origem."""

import json
import socket
import threading
import time

import pytest

from conftest import CAMPAIGN_PATH, make_storage
from devaneio.server import Catalog, TableService
from devaneio.server.accounts import AccountService
from devaneio.server.http import make_server


@pytest.fixture
def port(tmp_path):
    storage = make_storage(tmp_path / "mesas", max_tables=5)
    service = TableService(Catalog(CAMPAIGN_PATH.parent), storage)
    accounts = AccountService(storage.database, clock=time.time)
    server = make_server("127.0.0.1", 0, service, accounts=accounts, trust_proxy=True)
    thread = threading.Thread(target=lambda: server.serve_forever(poll_interval=0.02), daemon=True)
    thread.start()
    try:
        yield server.server_address[1]
    finally:
        server.shutdown()
        server.server_close()


def start(port, origin, *, length=100):
    """Um POST com o começo do corpo; o resto quem chama manda (ou não)."""
    conn = socket.create_connection(("127.0.0.1", port), timeout=5)
    head = (
        f"POST /tables/{'0' * 16}/preview HTTP/1.1\r\nHost: x\r\nX-Forwarded-For: {origin}\r\n"
        f"Content-Type: application/json\r\nContent-Length: {length}\r\n\r\n{{"
    )
    conn.sendall(head.encode())
    return conn


def status_of(conn):
    return int(conn.recv(4096).split()[1])


def test_a_body_that_drips_is_cut_at_the_total_deadline(port, monkeypatch):
    monkeypatch.setattr("devaneio.server.http.Handler.body_deadline", 0.5)
    started = time.monotonic()
    with start(port, "10.0.0.1") as conn:
        conn.settimeout(0.1)  # cada gota chega bem antes do prazo por leitura
        answer = b""
        while not answer and time.monotonic() - started < 5:
            try:
                conn.sendall(b" ")
                answer = conn.recv(4096)
            except TimeoutError:
                pass

    assert answer.startswith(b"HTTP/1.1 408")


def test_one_origin_cannot_hold_every_body_read(port, monkeypatch):
    monkeypatch.setattr("devaneio.server.http.MAX_BODY_READS_PER_ORIGIN", 2)
    held = [start(port, "10.0.0.1") for _ in range(2)]
    time.sleep(0.3)  # as duas já estão sendo lidas
    try:
        with start(port, "10.0.0.1") as third:
            assert status_of(third) == 429
        body = json.dumps({"invite_code": "x"}).encode()
        with start(port, "10.0.0.2", length=len(body)) as other:
            other.sendall(body[1:])
            assert status_of(other) != 429
    finally:
        for conn in held:
            conn.close()

    time.sleep(0.3)  # a vaga volta quando a conexão cai
    with start(port, "10.0.0.1", length=2) as again:
        again.sendall(b"}")
        assert status_of(again) != 429
