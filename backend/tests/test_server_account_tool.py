"""``devaneio conta redefinir`` (a redefinição do dono da máquina) e o que a exportação faz com a conta."""

import pytest

from conftest import CAMPAIGN_PATH, make_storage, track_database
from devaneio.server import Catalog, TableService
from devaneio.server.accounts import AccountService
from devaneio.server.cli_tools import account_main, export_main
from devaneio.server.database import DB_NAME, Database, acquire_instance_lock
from devaneio.server.models import CreateTableRequest, JoinRequest
from devaneio.server.passwords import Passwords

CORRECT = "uma senha longa"
NEW = "nova senha longa"


def folders(tmp_path):
    return ["--campanhas", str(CAMPAIGN_PATH.parent), "--dados", str(tmp_path / "dados")]


@pytest.fixture
def world(tmp_path):
    """Um servidor parado, com a conta ``ana`` e uma mesa em que ``ana`` tem assento."""
    storage = make_storage(tmp_path / "dados", max_tables=10)
    accounts = AccountService(
        storage.database, passwords=Passwords(n=2**4), clock=lambda: 1_000_000.0
    )
    started = accounts.signup("ana", "Ana", CORRECT, origin="x", local=True)
    tables = TableService(Catalog(CAMPAIGN_PATH.parent), storage, invite_source=lambda: "convite")
    created = tables.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Dora", seed=7)
    )
    tables.join_table(
        created.table_id,
        JoinRequest(name="Ana", invite_code="convite"),
        account_id=started.account.id,
    )
    storage.database.close()
    return tmp_path, created.table_id, started


def reopen(tmp_path):
    return AccountService(
        track_database(Database(tmp_path / "dados" / DB_NAME)),
        passwords=Passwords(n=2**4),
        clock=lambda: 1_000_000.0,
    )


def test_reset_prints_a_one_time_code_that_sets_a_new_password(world, capsys):
    tmp_path, _, started = world
    assert account_main(["redefinir", "ANA", *folders(tmp_path)]) == 0
    code = next(line for line in capsys.readouterr().out.split() if line.count("-") == 3)
    accounts = reopen(tmp_path)
    assert accounts.authenticate(started.token) is None
    assert accounts.recover("ana", code, NEW, origin="x").token
    with pytest.raises(Exception, match="usuário ou senha"):
        accounts.recover("ana", code, NEW, origin="x")


def test_reset_of_an_unknown_user_is_an_error(world, capsys):
    tmp_path, _, _ = world
    assert account_main(["redefinir", "ninguem", *folders(tmp_path)]) == 1
    assert "ninguem" in capsys.readouterr().err


def test_reset_cannot_run_while_the_server_holds_the_database(world, capsys):
    tmp_path, _, _ = world
    held = acquire_instance_lock(tmp_path / "dados")
    try:
        assert account_main(["redefinir", "ana", *folders(tmp_path)]) == 1
    finally:
        held.close()
    assert "um banco, um servidor" in capsys.readouterr().err


def test_the_code_is_never_written_to_the_error_stream(world, capsys):
    tmp_path, _, _ = world
    account_main(["redefinir", "ana", *folders(tmp_path)])
    captured = capsys.readouterr()
    code = next(line for line in captured.out.split() if line.count("-") == 3)
    assert code not in captured.err


def test_an_unknown_action_is_a_usage_error(world):
    tmp_path, _, _ = world
    with pytest.raises(SystemExit) as caught:
        account_main(["apagar", "ana", *folders(tmp_path)])
    assert caught.value.code == 2


def test_the_default_export_leaves_the_account_out_and_with_table_it_stays(world, tmp_path_factory):
    tmp_path, table_id, started = world
    plain = tmp_path / "simples.json"
    full = tmp_path / "cheia.json"
    assert export_main([table_id, "--saida", str(plain), *folders(tmp_path)]) == 0
    assert export_main([table_id, "--saida", str(full), "--com-mesa", *folders(tmp_path)]) == 0
    assert started.account.id not in plain.read_text(encoding="utf-8")
    assert started.account.id in full.read_text(encoding="utf-8")
