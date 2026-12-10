"""Amigos com aceite: pedir, aceitar, recusar, cancelar, remover, limites e o que cada um vê do outro."""

import hashlib
from itertools import count

import pytest
from sqlalchemy import text

from conftest import make_storage
from devaneio.server import ApiFailure
from devaneio.server.accounts import AccountService
from devaneio.server.friends import MAX_FRIENDS, MAX_PENDING, Friends
from devaneio.server.passwords import Passwords


class Clock:
    def __init__(self):
        self.now = 1_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture
def db(tmp_path):
    return make_storage(tmp_path / "dados", max_tables=5).database


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def accounts(db, clock):
    tokens = count(1)
    return AccountService(
        db,
        passwords=Passwords(n=2**4, scrypt=hashlib.scrypt),
        clock=clock,
        token_source=lambda: f"token-{next(tokens)}",
        max_accounts=500,
    )


@pytest.fixture
def friends(db, clock):
    return Friends(db, clock)


def person(accounts, handle):
    return accounts.signup(
        handle, handle.title(), "uma senha longa", origin="10.0.0.1", local=True
    ).account


@pytest.fixture
def ana(accounts):
    return person(accounts, "ana")


@pytest.fixture
def caio(accounts):
    return person(accounts, "caio")


def failure(call, *args):
    with pytest.raises(ApiFailure) as caught:
        call(*args)
    return caught.value


def handles(people):
    return [p.handle for p in people]


def test_a_new_account_has_no_friends_and_no_requests(friends, ana):
    view = friends.of(ana.id)
    assert (view.friends, view.incoming, view.outgoing) == ([], [], [])


def test_asking_creates_a_pending_request_both_sides_see_differently(friends, ana, caio):
    friends.ask(ana.id, "caio")
    assert handles(friends.of(ana.id).outgoing) == ["caio"]
    assert friends.of(ana.id).friends == []
    assert handles(friends.of(caio.id).incoming) == ["ana"]
    assert friends.of(caio.id).outgoing == []


def test_the_handle_is_matched_without_case_or_spaces(friends, ana, caio):
    friends.ask(ana.id, "  CAIO ")
    assert handles(friends.of(ana.id).outgoing) == ["caio"]


def test_accepting_makes_both_friends_and_clears_the_request(friends, ana, caio):
    friends.ask(ana.id, "caio")
    friends.accept(caio.id, ana.id)
    for mine, other in ((ana, "caio"), (caio, "ana")):
        view = friends.of(mine.id)
        assert handles(view.friends) == [other]
        assert view.incoming == view.outgoing == []


def test_only_the_addressee_can_accept(friends, ana, caio):
    friends.ask(ana.id, "caio")
    assert failure(friends.accept, ana.id, caio.id).status == 404
    assert friends.of(ana.id).friends == []


def test_accepting_nothing_is_not_found(friends, ana, caio):
    error = failure(friends.accept, caio.id, ana.id)
    assert (error.status, error.code) == (404, "friendship_not_found")


def test_asking_someone_who_already_asked_you_makes_you_friends(friends, ana, caio):
    friends.ask(ana.id, "caio")
    friends.ask(caio.id, "ana")
    assert handles(friends.of(ana.id).friends) == ["caio"]
    assert friends.of(caio.id).incoming == []


def test_declining_cancelling_and_removing_all_delete_the_link(friends, ana, caio):
    friends.ask(ana.id, "caio")
    friends.remove(caio.id, ana.id)  # recusar
    assert friends.of(ana.id).outgoing == []
    friends.ask(ana.id, "caio")
    friends.remove(ana.id, caio.id)  # cancelar
    assert friends.of(caio.id).incoming == []
    friends.ask(ana.id, "caio")
    friends.accept(caio.id, ana.id)
    friends.remove(caio.id, ana.id)  # remover
    assert friends.of(ana.id).friends == friends.of(caio.id).friends == []


def test_removing_what_does_not_exist_is_not_found(friends, ana, caio):
    assert failure(friends.remove, ana.id, caio.id).code == "friendship_not_found"


def test_one_can_ask_again_after_being_declined(friends, ana, caio):
    friends.ask(ana.id, "caio")
    friends.remove(caio.id, ana.id)
    friends.ask(ana.id, "caio")
    assert handles(friends.of(caio.id).incoming) == ["ana"]


@pytest.mark.parametrize(
    ("setup", "expected"),
    [
        ("nothing", (404, "account_not_found")),
        ("self", (422, "friend_self")),
        ("friends", (409, "already_friends")),
        ("pending", (409, "request_pending")),
    ],
)
def test_asking_refuses_the_impossible_cases(friends, ana, caio, setup, expected):
    handle = "caio"
    if setup == "nothing":
        handle = "ninguem"
    elif setup == "self":
        handle = "ana"
    elif setup == "friends":
        friends.ask(ana.id, "caio")
        friends.accept(caio.id, ana.id)
    elif setup == "pending":
        friends.ask(ana.id, "caio")
    error = failure(friends.ask, ana.id, handle)
    assert (error.status, error.code) == expected


def test_a_malformed_handle_is_just_not_found(friends, ana):
    assert failure(friends.ask, ana.id, "x'; drop table accounts;--").code == "account_not_found"


def test_the_listing_shows_only_handle_and_display_name(friends, ana, caio):
    friends.ask(ana.id, "caio")
    (seen,) = friends.of(ana.id).outgoing
    assert (seen.id, seen.handle, seen.display_name) == (caio.id, "caio", "Caio")
    assert set(vars(seen)) == {"id", "handle", "display_name"}


def test_the_listing_follows_a_renamed_account(friends, accounts, ana, caio):
    friends.ask(ana.id, "caio")
    accounts.rename(caio.id, "Caio Silva")
    assert friends.of(ana.id).outgoing[0].display_name == "Caio Silva"


def test_the_pending_requests_you_sent_are_capped(friends, accounts, ana):
    for n in range(MAX_PENDING):
        person(accounts, f"amigo{n:03}")
        friends.ask(ana.id, f"amigo{n:03}")
    person(accounts, "a-mais")
    assert failure(friends.ask, ana.id, "a-mais").code == "too_many_requests"


def test_the_friends_are_capped_on_both_sides(friends, accounts, ana, caio, db):
    ids = [person(accounts, f"p{n:03}").id for n in range(MAX_FRIENDS)]
    now = 1.0
    for other in ids:  # amizades já feitas, direto no banco
        db_insert(db, ana.id, other, now)
    friends.ask(caio.id, "ana")
    assert failure(friends.accept, ana.id, caio.id).code == "too_many_friends"
    assert failure(friends.ask, ana.id, "caio").code == "too_many_friends"


def db_insert(db, requester, addressee, now):
    db.write(
        lambda s: s.execute(
            text("INSERT INTO friendships VALUES (:a, :b, 'accepted', :t)"),
            {"a": requester, "b": addressee, "t": now},
        )
    )


def test_guessing_handles_is_slowed_down(friends, ana):
    for _ in range(5):
        failure(friends.ask, ana.id, "ninguem")
    assert failure(friends.ask, ana.id, "ninguem").status == 429


def test_the_link_dies_with_the_account(friends, db, ana, caio):
    friends.ask(ana.id, "caio")
    db.write(lambda s: s.execute(text("DELETE FROM accounts WHERE id = :i"), {"i": caio.id}))
    assert friends.of(ana.id).outgoing == []
    assert db.read(lambda s: s.execute(text("SELECT count(*) FROM friendships")).scalar()) == 0
