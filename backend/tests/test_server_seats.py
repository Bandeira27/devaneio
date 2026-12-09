"""Assentos e contas: reivindicar o assento de convidado, entrar já logado e entrar na mesa com a sessão da conta."""

import threading
from itertools import count

import pytest

from conftest import CAMPAIGN_PATH, make_storage, open_for_play
from devaneio.server import ApiFailure, Catalog, TableService
from devaneio.server.auth import AccountPass
from devaneio.server.models import CreateTableRequest, JoinRequest, LifecycleRequest

TOKENS = count(1)
INVITE = "convite-fixo"


@pytest.fixture
def service(tmp_path):
    return TableService(
        Catalog(CAMPAIGN_PATH.parent),
        make_storage(tmp_path / "mesas", max_tables=10),
        token_source=lambda: f"token-{next(TOKENS)}",
        invite_source=lambda: INVITE,
    )


@pytest.fixture
def table(service):
    created = service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7)
    )
    open_for_play(service, created.table_id)
    return created


def join(service, table, name="Bia", **kwargs):
    return service.join_table(table.table_id, JoinRequest(name=name, invite_code=INVITE), **kwargs)


def failure(call, *args, **kwargs):
    with pytest.raises(ApiFailure) as caught:
        call(*args, **kwargs)
    return caught.value


# --- reivindicar --------------------------------------------------------------------


def test_claiming_moves_the_seat_to_the_account_and_kills_the_guest_token(service, table):
    guest = join(service, table)
    view = service.claim_seat(table.table_id, guest.token, "conta-bia")
    assert (view.you, view.role) == (guest.player_id, "player")
    assert failure(service.get_table, table.table_id, guest.token).status == 401
    again = service.get_table(table.table_id, AccountPass("conta-bia"))
    assert again.you == guest.player_id


def test_claiming_keeps_the_name_the_role_and_the_other_players(service, table):
    guest = join(service, table, "Bia")
    before = service.get_table(table.table_id, guest.token)
    service.claim_seat(table.table_id, guest.token, "conta-bia")
    after = service.get_table(table.table_id, AccountPass("conta-bia"))
    assert after.players == before.players
    assert after.revision == before.revision


def test_the_host_seat_can_be_claimed_and_keeps_the_host_role(service, table):
    view = service.claim_seat(table.table_id, table.host_token, "conta-ana")
    assert (view.role, view.you) == ("host", "p1")
    assert service.get_table(table.table_id, AccountPass("conta-ana")).role == "host"


def test_a_token_that_is_nobody_s_cannot_claim(service, table):
    error = failure(service.claim_seat, table.table_id, "token-que-nao-existe", "conta-bia")
    assert (error.status, error.code) == (401, "unauthorized")


def test_an_unknown_table_is_404(service):
    error = failure(service.claim_seat, "0123456789abcdef", "x", "conta-bia")
    assert (error.status, error.code) == (404, "table_not_found")


def test_an_account_cannot_take_a_second_seat_in_the_same_table(service, table):
    first = join(service, table, "Bia")
    second = join(service, table, "Caio")
    service.claim_seat(table.table_id, first.token, "conta-bia")
    error = failure(service.claim_seat, table.table_id, second.token, "conta-bia")
    assert (error.status, error.code) == (409, "account_already_seated")
    assert service.get_table(table.table_id, second.token).you == second.player_id  # nada mudou


def test_a_second_claim_with_the_dead_guest_token_is_401(service, table):
    guest = join(service, table)
    service.claim_seat(table.table_id, guest.token, "conta-bia")
    assert failure(service.claim_seat, table.table_id, guest.token, "conta-bia").status == 401


def test_two_simultaneous_claims_of_one_seat_let_exactly_one_through(service, table):
    guest = join(service, table)
    results = []

    def claim(account):
        try:
            service.claim_seat(table.table_id, guest.token, account)
            results.append("ok")
        except ApiFailure as exc:
            results.append(exc.status)

    threads = [threading.Thread(target=claim, args=(f"conta-{n}",)) for n in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(results, key=str) == [401, 401, 401, "ok"]


def test_a_seat_of_an_ended_table_can_still_be_claimed(service, table):
    guest = join(service, table)
    revision = service.get_table(table.table_id, table.host_token).revision
    service.set_phase(
        table.table_id, table.host_token, LifecycleRequest(action="end", revision=revision)
    )
    view = service.claim_seat(table.table_id, guest.token, "conta-bia")
    assert view.phase == "ended"


# --- entrar já logado -----------------------------------------------------------------


def test_joining_logged_in_creates_a_seat_with_no_guest_token(service, table):
    joined = join(service, table, "Bia", account_id="conta-bia")
    assert joined.token is None
    view = service.get_table(table.table_id, AccountPass("conta-bia"))
    assert view.you == joined.player_id


def test_joining_logged_in_still_respects_the_invite_the_name_and_the_limit(service, table):
    bad = JoinRequest(name="Bia", invite_code="errado")
    assert failure(service.join_table, table.table_id, bad, account_id="conta-bia").status == 401
    join(service, table, "Bia", account_id="conta-bia")
    assert failure(join, service, table, "bia", account_id="conta-x").code == "name_taken"


def test_an_account_cannot_join_the_same_table_twice(service, table):
    join(service, table, "Bia", account_id="conta-bia")
    error = failure(join, service, table, "Outra", account_id="conta-bia")
    assert (error.status, error.code) == (409, "account_already_seated")


def test_a_session_of_an_account_with_no_seat_is_401(service, table):
    error = failure(service.get_table, table.table_id, AccountPass("conta-de-fora"))
    assert (error.status, error.code) == (401, "unauthorized")


def test_the_views_never_show_which_account_holds_a_seat(service, table):
    join(service, table, "Bia", account_id="conta-bia")
    text = service.get_table(table.table_id, table.host_token).model_dump_json()
    assert "conta-bia" not in text
    assert "account_id" not in text
