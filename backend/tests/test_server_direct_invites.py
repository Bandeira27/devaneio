"""Convite direto para a mesa: o anfitrião convida um amigo, o amigo aceita ou recusa, sem código nem link."""

import hashlib
from itertools import count

import pytest
from sqlalchemy import text

from conftest import CAMPAIGN_PATH, make_storage
from devaneio.server import ApiFailure, Catalog, TableService
from devaneio.server.accounts import AccountService
from devaneio.server.auth import AccountPass
from devaneio.server.direct_invites import MAX_PENDING_RECEIVED, DirectInvites
from devaneio.server.models import CreateTableRequest, JoinRequest, LifecycleRequest
from devaneio.server.passwords import Passwords

INVITE = "convite-fixo"


class Clock:
    now = 1_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture
def world(tmp_path):
    storage = make_storage(tmp_path / "mesas", max_tables=40)
    tokens = count(1)
    service = TableService(
        Catalog(CAMPAIGN_PATH.parent),
        storage,
        token_source=lambda: f"token-{next(tokens)}",
        invite_source=lambda: INVITE,
    )
    accounts = AccountService(
        storage.database,
        passwords=Passwords(n=2**4, scrypt=hashlib.scrypt),
        clock=Clock(),
        token_source=lambda: f"sessao-{next(tokens)}",
        max_accounts=500,
    )
    direct = DirectInvites(service, accounts, Clock())
    return service, accounts, direct


def person(accounts, handle):
    return accounts.signup(
        handle, handle.title(), "uma senha longa", origin="x", local=True
    ).account


def befriend(accounts, a, b):
    accounts.friends.ask(a.id, b.handle)
    accounts.friends.accept(b.id, a.id)


@pytest.fixture
def ana(world):
    return person(world[1], "ana")


@pytest.fixture
def caio(world):
    return person(world[1], "caio")


@pytest.fixture
def table(world, ana, caio):
    """Uma mesa de Ana (anfitriã com conta), com Caio já amigo dela."""
    service, accounts, _ = world
    created = service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7)
    )
    service.claim_seat(created.table_id, created.host_token, ana.id)
    befriend(accounts, ana, caio)
    return created


def failure(call, *args):
    with pytest.raises(ApiFailure) as caught:
        call(*args)
    return caught.value


def host(ana):
    return AccountPass(ana.id)


def test_the_host_invites_a_friend_and_the_friend_sees_it(world, ana, caio, table):
    _, _, direct = world
    direct.invite(table.table_id, host(ana), caio.id)
    (seen,) = direct.received(caio.id)
    assert (seen.table_id, seen.title, seen.host_name, seen.players) == (
        table.table_id,
        "A Sombra do Vale",
        "Ana",
        1,
    )
    (pending,) = direct.pending(table.table_id, host(ana))
    assert (pending.account_id, pending.handle, pending.display_name) == (caio.id, "caio", "Caio")


def test_the_invitation_never_carries_the_table_secrets(world, ana, caio, table):
    _, _, direct = world
    direct.invite(table.table_id, host(ana), caio.id)
    dumped = str(direct.received(caio.id)) + str(direct.pending(table.table_id, host(ana)))
    assert INVITE not in dumped
    assert table.host_token not in dumped


def test_accepting_seats_the_account_with_its_display_name_and_clears_the_invite(
    world, ana, caio, table
):
    service, _, direct = world
    direct.invite(table.table_id, host(ana), caio.id)
    mine = direct.accept(caio.id, table.table_id, None)
    assert (mine.table_id, mine.role, mine.player_name) == (table.table_id, "player", "Caio")
    assert [m.table_id for m in service.my_tables(caio.id)] == [table.table_id]
    assert direct.received(caio.id) == []
    assert direct.pending(table.table_id, host(ana)) == []
    view = service.get_table(table.table_id, AccountPass(caio.id))
    assert view.role == "player"


def test_accepting_can_pick_another_name(world, ana, caio, table):
    _, _, direct = world
    direct.invite(table.table_id, host(ana), caio.id)
    assert direct.accept(caio.id, table.table_id, "Cacá").player_name == "Cacá"


def test_a_taken_name_is_refused_and_the_invite_stays(world, ana, table):
    service, accounts, direct = world
    bia = person(accounts, "bia")
    befriend(accounts, ana, bia)
    service.join_table(
        table.table_id, JoinRequest(name="Bia", invite_code=INVITE)
    )  # alguém já é "Bia"
    direct.invite(table.table_id, host(ana), bia.id)
    assert failure(direct.accept, bia.id, table.table_id, None).code == "name_taken"
    assert len(direct.received(bia.id)) == 1
    assert direct.accept(bia.id, table.table_id, "Bia Dois").player_name == "Bia Dois"


def test_declining_deletes_the_invite_and_the_host_may_invite_again(world, ana, caio, table):
    _, _, direct = world
    direct.invite(table.table_id, host(ana), caio.id)
    direct.decline(caio.id, table.table_id)
    assert direct.received(caio.id) == []
    direct.invite(table.table_id, host(ana), caio.id)
    assert len(direct.received(caio.id)) == 1


def test_the_host_can_cancel_a_pending_invite(world, ana, caio, table):
    _, _, direct = world
    direct.invite(table.table_id, host(ana), caio.id)
    direct.cancel(table.table_id, host(ana), caio.id)
    assert direct.received(caio.id) == []
    assert failure(direct.cancel, table.table_id, host(ana), caio.id).code == "invite_not_found"


def test_without_an_invite_there_is_nothing_to_accept_or_decline(world, caio, table):
    _, _, direct = world
    assert failure(direct.accept, caio.id, table.table_id, None).code == "invite_not_found"
    assert failure(direct.decline, caio.id, table.table_id).code == "invite_not_found"


def test_only_a_host_with_an_account_invites(world, ana, caio, table):
    service, _, direct = world
    guest = service.join_table(table.table_id, JoinRequest(name="Dora", invite_code=INVITE))
    assert failure(direct.invite, table.table_id, guest.token, caio.id).status == 403
    assert failure(direct.invite, table.table_id, AccountPass(caio.id), caio.id).status == 401
    guest_host = service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Eva", seed=1)
    )
    assert (
        failure(direct.invite, guest_host.table_id, guest_host.host_token, caio.id).code
        == "account_required"
    )


def test_only_friends_can_be_invited(world, ana, table):
    _, accounts, direct = world
    estranho = person(accounts, "estranho")
    assert failure(direct.invite, table.table_id, host(ana), estranho.id).code == "not_a_friend"
    assert (
        failure(direct.invite, table.table_id, host(ana), "conta-que-nao-existe").code
        == "not_a_friend"
    )
    accounts.friends.ask(ana.id, "estranho")  # pedido pendente ainda não é amizade
    assert failure(direct.invite, table.table_id, host(ana), estranho.id).code == "not_a_friend"


def test_a_second_invite_to_the_same_account_is_refused(world, ana, caio, table):
    _, _, direct = world
    direct.invite(table.table_id, host(ana), caio.id)
    assert failure(direct.invite, table.table_id, host(ana), caio.id).code == "invite_pending"


def test_someone_already_at_the_table_cannot_be_invited(world, ana, caio, table):
    service, _, direct = world
    guest = service.join_table(table.table_id, JoinRequest(name="Caio", invite_code=INVITE))
    service.claim_seat(table.table_id, guest.token, caio.id)
    assert failure(direct.invite, table.table_id, host(ana), caio.id).code == "already_seated"


def test_an_ended_table_takes_no_invites_and_stale_ones_disappear(world, ana, caio, table):
    service, _, direct = world
    direct.invite(table.table_id, host(ana), caio.id)
    revision = service.get_table(table.table_id, host(ana)).revision
    service.set_phase(table.table_id, host(ana), LifecycleRequest(action="end", revision=revision))
    assert direct.received(caio.id) == []
    assert failure(direct.accept, caio.id, table.table_id, None).code == "invite_not_found"
    assert failure(direct.invite, table.table_id, host(ana), caio.id).code == "table_ended"


def test_an_archived_table_hides_its_invites(world, ana, caio, table):
    service, _, direct = world
    direct.invite(table.table_id, host(ana), caio.id)
    service.storage.archive(table.table_id)
    assert direct.received(caio.id) == []


def test_the_table_capacity_counts_seats_and_pending_invites(world, ana, table):
    _service, accounts, direct = world
    for n in range(7):  # 1 anfitriã + 7 amigos convidados = 8
        friend = person(accounts, f"amigo{n}")
        befriend(accounts, ana, friend)
        direct.invite(table.table_id, host(ana), friend.id)
    extra = person(accounts, "extra")
    befriend(accounts, ana, extra)
    assert failure(direct.invite, table.table_id, host(ana), extra.id).code == "table_full"


def test_an_account_keeps_a_limited_number_of_received_invites(world, ana, caio, table, tmp_path):
    service, accounts, direct = world
    for n in range(MAX_PENDING_RECEIVED):
        other = service.create_table(
            CreateTableRequest(campaign_id="sombra-do-vale", host_name=f"H{n}", seed=n)
        )
        boss = person(accounts, f"chefe{n:02}")
        service.claim_seat(other.table_id, other.host_token, boss.id)
        befriend(accounts, boss, caio)
        direct.invite(other.table_id, AccountPass(boss.id), caio.id)
    assert failure(direct.invite, table.table_id, host(ana), caio.id).code == "too_many_invites"


def test_undoing_the_friendship_cancels_the_invites_between_them(world, ana, caio, table):
    _, accounts, direct = world
    direct.invite(table.table_id, host(ana), caio.id)
    accounts.friends.remove(caio.id, ana.id)
    assert direct.received(caio.id) == []
    assert direct.pending(table.table_id, host(ana)) == []


def test_joining_by_the_link_makes_the_invite_stale(world, ana, caio, table):
    service, _, direct = world
    direct.invite(table.table_id, host(ana), caio.id)
    service.join_table(
        table.table_id, JoinRequest(name="Caio", invite_code=INVITE), account_id=caio.id
    )
    assert direct.received(caio.id) == []
    assert direct.pending(table.table_id, host(ana)) == []


def test_the_invite_dies_with_the_account(world, ana, caio, table):
    service, _accounts, direct = world
    direct.invite(table.table_id, host(ana), caio.id)
    db = service.storage.database
    db.write(lambda s: s.execute(text("DELETE FROM accounts WHERE id = :i"), {"i": caio.id}))
    assert db.read(lambda s: s.execute(text("SELECT count(*) FROM table_invites")).scalar()) == 0


def test_an_invite_cancelled_just_before_the_join_does_not_let_the_account_in(
    world, ana, caio, table
):
    service, _, direct = world
    direct.invite(table.table_id, host(ana), caio.id)
    gone = lambda: False  # noqa: E731 — o convite sumiu entre a conferência e o assento
    assert (
        failure(service.join_by_invitation, table.table_id, "Caio", caio.id, gone).code
        == "invite_not_found"
    )
    assert service.my_tables(caio.id) == []


def test_accepting_after_the_friendship_ended_or_a_cancel_finds_no_invite(world, ana, caio, table):
    _, accounts, direct = world
    direct.invite(table.table_id, host(ana), caio.id)
    direct.cancel(table.table_id, host(ana), caio.id)
    assert failure(direct.accept, caio.id, table.table_id, None).code == "invite_not_found"
    direct.invite(table.table_id, host(ana), caio.id)
    accounts.friends.remove(ana.id, caio.id)
    assert failure(direct.accept, caio.id, table.table_id, None).code == "invite_not_found"


def test_accepting_someone_elses_invite_is_not_possible(world, ana, caio, table):
    _, accounts, direct = world
    outro = person(accounts, "outro")
    direct.invite(table.table_id, host(ana), caio.id)
    assert failure(direct.accept, outro.id, table.table_id, None).code == "invite_not_found"


def test_a_full_table_refuses_the_accept_and_keeps_the_invite(world, ana, caio, table):
    service, _, direct = world
    direct.invite(table.table_id, host(ana), caio.id)
    for n in range(7):  # o código de convite enche a mesa depois do convite direto
        service.join_table(table.table_id, JoinRequest(name=f"J{n}", invite_code=INVITE))
    assert failure(direct.accept, caio.id, table.table_id, None).code == "table_full"
    assert len(direct.received(caio.id)) == 1
