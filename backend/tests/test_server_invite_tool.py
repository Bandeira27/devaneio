"""``devaneio convite``: o dono gera, no terminal, um convite de cadastro direto no banco (com o servidor de pé ou parado)."""

import time

import pytest
from sqlalchemy import text

from conftest import CAMPAIGN_PATH, make_storage
from devaneio.server import ApiFailure
from devaneio.server.accounts import MAX_PENDING_SIGNUP_INVITES, AccountService
from devaneio.server.cli_tools import invite_main
from devaneio.server.database import acquire_instance_lock
from devaneio.server.passwords import Passwords

CORRECT = "uma senha longa"


def folders(tmp_path):
    return ["--campanhas", str(CAMPAIGN_PATH.parent), "--dados", str(tmp_path / "dados")]


@pytest.fixture
def server(tmp_path):
    """Um servidor de pé: o banco aberto e a trava da pasta de dados nas mãos dele."""
    storage = make_storage(tmp_path / "dados", max_tables=5)
    lock = acquire_instance_lock(tmp_path / "dados")
    service = AccountService(storage.database, passwords=Passwords(n=2**4), clock=time.time)
    yield storage, service
    if lock is not None:
        lock.close()


def printed_code(out):
    return next(line for line in out.splitlines() if line.startswith("Código: ")).split(": ", 1)[1]


def test_it_prints_a_code_that_opens_exactly_one_signup_while_the_server_runs(
    tmp_path, server, capsys
):
    _, service = server
    assert invite_main(folders(tmp_path)) == 0
    out = capsys.readouterr().out
    assert "7 dias" in out
    code = printed_code(out)
    assert service.signup("ana", "Ana", CORRECT, origin="x", local=False, signup_code=code)
    with pytest.raises(ApiFailure) as caught:  # o mesmo código não abre uma segunda conta
        service.signup("bia", "Bia", CORRECT, origin="x", local=False, signup_code=code)
    assert caught.value.code == "invalid_invite"


def test_each_run_prints_a_different_code(tmp_path, server, capsys):
    assert invite_main(folders(tmp_path)) == 0
    first = printed_code(capsys.readouterr().out)
    assert invite_main(folders(tmp_path)) == 0
    assert printed_code(capsys.readouterr().out) != first


def test_it_says_so_when_there_is_no_database(tmp_path, capsys):
    assert invite_main(folders(tmp_path)) == 1
    assert "não há banco" in capsys.readouterr().err


def test_it_refuses_when_the_pending_cap_is_reached(tmp_path, server, capsys):
    _, service = server
    for _ in range(MAX_PENDING_SIGNUP_INVITES):
        service.issue_signup_invite()
    assert invite_main(folders(tmp_path)) == 1
    assert "convites de cadastro demais" in capsys.readouterr().err


def test_it_asks_to_start_the_server_once_when_the_database_is_old(tmp_path, server, capsys):
    storage, _ = server
    storage.database.write(lambda session: session.execute(text("PRAGMA user_version = 1")))
    assert invite_main(folders(tmp_path)) == 1
    assert "suba o servidor uma vez" in capsys.readouterr().err
