"""O teto de conexões simultâneas: acima dele, 503 com Retry-After; ao liberar uma, o servidor volta a atender."""

import socket
import threading
import time

import pytest

from conftest import CAMPAIGN_PATH, make_storage
from devaneio.server import Catalog, TableService
from devaneio.server.http import make_server


def serving(tmp_path, max_connections):
    service = TableService(
        Catalog(CAMPAIGN_PATH.parent), make_storage(tmp_path / "d", max_tables=3)
    )
    server = make_server("127.0.0.1", 0, service, max_connections=max_connections)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def raw_answer(port):
    with socket.create_connection(("127.0.0.1", port), timeout=5) as conn:
        conn.sendall(b"GET /health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n")
        data = b""
        while chunk := conn.recv(4096):
            data += chunk
        return data.decode()


@pytest.fixture
def server(tmp_path):
    made = []

    def build(limit):
        made.append(serving(tmp_path, limit))
        return made[-1]

    yield build
    for s in made:
        s.shutdown()
        s.server_close()


def test_a_connection_over_the_limit_gets_503_with_retry_after(server):
    running = server(1)
    port = running.server_address[1]
    holder = socket.create_connection(
        ("127.0.0.1", port), timeout=5
    )  # ocupa a única vaga, sem pedir nada
    try:
        time.sleep(0.2)
        answer = raw_answer(port)
        assert answer.startswith("HTTP/1.1 503")
        assert "Retry-After:" in answer
    finally:
        holder.close()


def test_the_slot_comes_back_when_the_connection_closes(server):
    running = server(1)
    port = running.server_address[1]
    holder = socket.create_connection(("127.0.0.1", port), timeout=5)
    time.sleep(0.2)
    holder.close()
    for _ in range(50):  # a thread da conexão fechada leva um instante para liberar a vaga
        if raw_answer(port).startswith("HTTP/1.1 200"):
            return
        time.sleep(0.1)
    pytest.fail("a vaga não voltou depois de fechar a conexão")


def test_zero_means_no_ceiling(server):
    running = server(0)
    port = running.server_address[1]
    holders = [socket.create_connection(("127.0.0.1", port), timeout=5) for _ in range(5)]
    try:
        time.sleep(0.2)
        assert raw_answer(port).startswith("HTTP/1.1 200")
    finally:
        for holder in holders:
            holder.close()
