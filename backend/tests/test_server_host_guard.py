"""Criar mesa sem conta é privilégio desta máquina: um nome de fora apontado para o loopback não o ganha."""

import http.client
import json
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
    server = make_server("127.0.0.1", 0, service, accounts=accounts)  # sem editor, como na imagem
    thread = threading.Thread(target=lambda: server.serve_forever(poll_interval=0.02), daemon=True)
    thread.start()
    try:
        yield server.server_address[1]
    finally:
        server.shutdown()
        server.server_close()


def create(port, host):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    body = json.dumps({"campaign_id": "sombra-do-vale", "host_name": "Ana"})
    conn.request("POST", "/tables", body, {"Host": host, "Content-Type": "application/json"})
    response = conn.getresponse()
    answer = response.status, json.loads(response.read())
    conn.close()
    return answer


def test_a_foreign_host_on_the_loopback_cannot_create_a_table_without_an_account(port):
    status, answer = create(port, f"evil.example:{port}")

    assert (status, answer["error"]["code"]) == (401, "sign_in_required")


def test_this_machine_still_creates_a_table_without_an_account(port):
    assert create(port, f"localhost:{port}")[0] == 201
