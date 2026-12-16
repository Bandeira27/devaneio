"""``devaneio convite``: o dono gera, no terminal, um convite de cadastro no servidor que está de pé."""

import threading

import pytest

from conftest import CAMPAIGN_PATH, make_storage
from devaneio.server import Catalog, TableService
from devaneio.server.accounts import AccountService
from devaneio.server.cli_tools import invite_main
from devaneio.server.editor import EditorService
from devaneio.server.http import make_server
from devaneio.server.passwords import Passwords

CORRECT = "uma senha longa"


@pytest.fixture
def accounts(tmp_path):
    storage = make_storage(tmp_path / "dados", max_tables=5)
    return storage, AccountService(
        storage.database, passwords=Passwords(n=2**4), clock=lambda: 1_000_000.0
    )


def running(storage, accounts, *, editor=True):
    tables = TableService(Catalog(CAMPAIGN_PATH.parent), storage)
    server = make_server(
        "127.0.0.1",
        0,
        tables,
        None,
        EditorService(tables.catalog, storage) if editor else None,
        accounts=accounts,
    )
    threading.Thread(target=lambda: server.serve_forever(poll_interval=0.02), daemon=True).start()
    return server


def test_it_prints_a_code_that_opens_exactly_one_signup(accounts, capsys):
    storage, service = accounts
    server = running(storage, service)
    try:
        assert invite_main(["--porta", str(server.server_address[1])]) == 0
    finally:
        server.shutdown()
    out = capsys.readouterr().out
    code = next(line for line in out.splitlines() if line.startswith("Código: ")).split(": ", 1)[1]
    assert service.signup("ana", "Ana", CORRECT, origin="x", local=False, signup_code=code)
    assert "7 dias" in out


def test_it_says_so_when_the_server_is_not_running(capsys):
    assert invite_main(["--porta", "1"]) == 1
    assert "não consegui falar com o servidor" in capsys.readouterr().err


def test_it_says_so_when_the_editor_is_off(accounts, capsys):
    storage, service = accounts
    server = running(storage, service, editor=False)
    try:
        assert invite_main(["--porta", str(server.server_address[1])]) == 1
    finally:
        server.shutdown()
    assert "--sem-editor" in capsys.readouterr().err
