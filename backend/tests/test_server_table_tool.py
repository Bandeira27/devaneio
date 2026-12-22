"""``devaneio mesa``: o dono arquiva mesas, troca o convite e tira um assento, com o servidor parado."""

import time

import pytest

from conftest import CAMPAIGN_PATH, make_storage
from devaneio.server import ApiFailure, Catalog, TableService
from devaneio.server.database import acquire_instance_lock
from devaneio.server.models import CreateTableRequest, JoinRequest
from devaneio.server.table_tool import table_main


def folders(tmp_path):
    return ["--campanhas", str(CAMPAIGN_PATH.parent), "--dados", str(tmp_path / "dados")]


@pytest.fixture
def storage(tmp_path):
    return make_storage(tmp_path / "dados", max_tables=5)


@pytest.fixture
def service(storage):
    return TableService(Catalog(CAMPAIGN_PATH.parent), storage, clock=time.time)


@pytest.fixture
def table(service):
    request = CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7)
    return service.create_table(request)


def join(service, table, name, code=None):
    request = JoinRequest(invite_code=code or table.invite_code, name=name)
    return service.join_table(table.table_id, request)


def refused(call, *args):
    with pytest.raises(ApiFailure) as caught:
        call(*args)
    return caught.value.code


def run(tmp_path, *args):
    return table_main([*args, *folders(tmp_path)])


def test_it_lists_the_tables_with_their_seats(tmp_path, service, table, capsys):
    join(service, table, "Bia")

    assert run(tmp_path, "listar") == 0

    out = capsys.readouterr().out
    assert table.table_id in out
    assert "p2 Bia" in out


def test_archiving_takes_the_table_out_of_play(tmp_path, storage, table):
    assert run(tmp_path, "arquivar", table.table_id) == 0

    assert not storage.exists(table.table_id)
    assert storage.exists(table.table_id, scope="archived")


def test_a_new_invite_replaces_the_old_one(tmp_path, service, table, capsys):
    assert run(tmp_path, "trocar-convite", table.table_id) == 0
    out = capsys.readouterr().out
    code = next(line for line in out.splitlines() if line.startswith("Código: ")).split()[1]

    assert refused(join, service, table, "Bia") == "invalid_invite"
    assert join(service, table, "Bia", code).player_id == "p2"
    assert f"/#/entrar/{table.table_id}/{code}" in out


def test_a_removed_seat_loses_its_token_and_frees_the_place_and_the_name(tmp_path, service, table):
    taken = join(service, table, "Bia")
    for name in ("C", "D", "E", "F", "G", "H"):
        join(service, table, name)

    assert run(tmp_path, "tirar", table.table_id, "p2") == 0

    assert refused(service.get_table, table.table_id, taken.token) == "unauthorized"
    again = join(service, table, "Bia")
    assert again.player_id == "p9"


@pytest.mark.parametrize("player", ["p1", "p7"])
def test_the_host_and_an_unknown_seat_are_not_removed(tmp_path, table, player, capsys):
    assert run(tmp_path, "tirar", table.table_id, player) == 1
    assert "erro:" in capsys.readouterr().err


@pytest.mark.parametrize("action", ["arquivar", "trocar-convite"])
def test_an_unknown_table_is_an_error(tmp_path, storage, action, capsys):
    assert run(tmp_path, action, "0" * 16) == 1
    assert "erro:" in capsys.readouterr().err


def test_it_does_not_change_a_table_while_the_server_runs(tmp_path, table, capsys):
    lock = acquire_instance_lock(tmp_path / "dados")
    try:
        assert run(tmp_path, "trocar-convite", table.table_id) == 1
        assert run(tmp_path, "listar") == 0  # só lê
    finally:
        if lock is not None:
            lock.close()
    assert "erro:" in capsys.readouterr().err
