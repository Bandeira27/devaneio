"""As mesas de uma conta, vindas do servidor: o que a conta vê de cada uma e o que nunca vaza."""

import threading
from itertools import count

import pytest
from sqlalchemy import text

from conftest import CAMPAIGN_PATH, make_storage, open_for_play
from devaneio.server import Catalog, TableService
from devaneio.server.app import ENDED_KEPT_PER_HOST
from devaneio.server.errors import ApiFailure
from devaneio.server.models import CommandRequest, CreateTableRequest, JoinRequest, LifecycleRequest
from devaneio.server.my_tables import MyTables

TOKENS = count(1)
INVITE = "convite-fixo"


@pytest.fixture
def storage(tmp_path):
    return make_storage(tmp_path / "mesas", max_tables=10)


@pytest.fixture
def service(storage):
    return TableService(
        Catalog(CAMPAIGN_PATH.parent),
        storage,
        token_source=lambda: f"token-{next(TOKENS)}",
        invite_source=lambda: INVITE,
    )


def new_table(service, host="Ana"):
    return service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name=host, seed=7)
    )


def join(service, table, name, account_id=None):
    return service.join_table(
        table.table_id, JoinRequest(name=name, invite_code=INVITE), account_id=account_id
    )


def test_a_conta_without_seats_has_no_tables(service):
    new_table(service)
    assert service.my_tables("conta-ninguem") == []


def test_the_seat_a_account_joined_shows_with_title_role_and_name(service):
    table = new_table(service)
    joined = join(service, table, "Bia", account_id="conta-bia")
    (mine,) = service.my_tables("conta-bia")
    assert mine.table_id == table.table_id
    assert (mine.role, mine.player_id, mine.player_name) == ("player", joined.player_id, "Bia")
    assert mine.campaign_id == "sombra-do-vale"
    assert mine.title == "A Sombra do Vale"
    assert mine.phase == "lobby"


def test_a_claimed_guest_seat_shows_up_and_the_host_seat_is_the_host_role(service):
    table = new_table(service)
    guest = join(service, table, "Bia")
    service.claim_seat(table.table_id, guest.token, "conta-bia")
    service.claim_seat(table.table_id, table.host_token, "conta-ana")
    assert [m.role for m in service.my_tables("conta-bia")] == ["player"]
    assert [m.role for m in service.my_tables("conta-ana")] == ["host"]


def test_other_accounts_and_guests_never_appear_in_the_list(service):
    table = new_table(service)
    join(service, table, "Bia", account_id="conta-bia")
    join(service, table, "Caio")  # convidado
    assert len(service.my_tables("conta-bia")) == 1
    assert service.my_tables("conta-caio") == []


def test_the_most_recently_changed_table_comes_first(service):
    old = new_table(service)
    join(service, old, "Bia", account_id="conta-bia")
    fresh = new_table(service, "Dora")
    join(service, fresh, "Bia", account_id="conta-bia")
    assert [m.table_id for m in service.my_tables("conta-bia")] == [fresh.table_id, old.table_id]


def test_the_phase_follows_the_table(service):
    table = new_table(service)
    open_for_play(service, table.table_id)
    joined = join(service, table, "Bia", account_id="conta-bia")
    assert joined.player_id
    service.set_phase(
        table.table_id,
        table.host_token,
        LifecycleRequest(
            action="end", revision=service.get_table(table.table_id, table.host_token).revision
        ),
    )
    assert service.my_tables("conta-bia")[0].phase == "ended"


def test_archived_tables_are_hidden(service, storage):
    table = new_table(service)
    join(service, table, "Bia", account_id="conta-bia")
    storage.archive(table.table_id)
    assert service.my_tables("conta-bia") == []


def test_an_id_with_like_wildcards_matches_nothing_else(service):
    table = new_table(service)
    join(service, table, "Bia", account_id="conta-bia")
    assert service.my_tables("%") == []
    assert service.my_tables("conta-b_a") == []


def test_no_secret_is_in_the_listing(service):
    table = new_table(service)
    guest = join(service, table, "Bia")
    service.claim_seat(table.table_id, guest.token, "conta-bia")
    dumped = service.my_tables("conta-bia")[0].model_dump_json()
    for secret in (INVITE, guest.token, table.host_token):
        assert secret not in dumped


def test_a_table_whose_campaign_left_the_catalog_still_shows_without_a_campaign_id(
    service, tmp_path
):
    table = new_table(service)
    join(service, table, "Bia", account_id="conta-bia")
    empty = Catalog(tmp_path)  # um catálogo sem a campanha
    (mine,) = MyTables(empty, service.storage).of("conta-bia")
    assert (mine.campaign_id, mine.title) == (None, "Campanha removida")


def test_the_order_ties_break_by_table_id(service):
    first, second = new_table(service), new_table(service, "Dora")
    for table in (first, second):
        join(service, table, "Bia", account_id="conta-bia")
    service.storage._db.write(  # as duas na mesma gravação: só o desempate decide
        lambda db: db.execute(text("UPDATE tables SET updated_at = 5"))
    )
    ids = [m.table_id for m in service.my_tables("conta-bia")]
    assert ids == sorted(ids)


# --- a mesa criada já logado e o limite por conta -------------------------------------------


def test_a_table_created_logged_in_is_the_accounts_and_the_host_keeps_the_token(service):
    created = service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7),
        account_id="conta-ana",
    )
    (mine,) = service.my_tables("conta-ana")
    assert (mine.table_id, mine.role, mine.player_id) == (created.table_id, "host", "p1")
    assert created.host_token  # o anfitrião segue entrando também pelo token deste navegador


def test_a_table_created_without_an_account_is_nobodys(service):
    new_table(service)
    assert service.my_tables("conta-ana") == []


def _limited(storage, limit):
    return TableService(
        Catalog(CAMPAIGN_PATH.parent),
        storage,
        token_source=lambda: f"token-{next(TOKENS)}",
        invite_source=lambda: INVITE,
        max_tables_per_account=limit,
    )


def test_an_account_cannot_host_more_active_tables_than_the_limit(storage):
    service = _limited(storage, 2)
    for _ in range(2):
        service.create_table(
            CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7),
            account_id="conta-ana",
        )
    with pytest.raises(ApiFailure) as refused:
        service.create_table(
            CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7),
            account_id="conta-ana",
        )
    assert (refused.value.status, refused.value.code) == (409, "account_table_limit")
    # outra conta e a mesa local (sem conta) não entram nessa conta
    service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Bia", seed=7),
        account_id="conta-bia",
    )
    new_table(service)


def test_a_table_where_the_account_only_plays_does_not_count_toward_the_limit(storage):
    service = _limited(storage, 1)
    other = service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Bia", seed=7),
        account_id="conta-bia",
    )
    join(service, other, "Ana", account_id="conta-ana")
    service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7),
        account_id="conta-ana",
    )


def test_simultaneous_creations_of_one_account_respect_the_limit(storage):
    service = _limited(storage, 2)
    results: list[str] = []

    def create():
        try:
            service.create_table(
                CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7),
                account_id="conta-ana",
            )
            results.append("ok")
        except ApiFailure as refused:
            results.append(refused.code)

    threads = [threading.Thread(target=create) for _ in range(6)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(results) == ["account_table_limit"] * 4 + ["ok"] * 2


# --- o desfecho da mesa encerrada ---------------------------------------------------------


def hosted_by_ana(service):
    """Uma mesa em andamento cujo anfitrião (Ana, com um personagem) tem conta; devolve a mesa e quem joga as linhas."""
    table = service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7),
        account_id="conta-ana",
    )
    open_for_play(service, table.table_id)

    def play(line):
        revision = service.get_table(table.table_id, table.host_token).revision
        return service.run_command(
            table.table_id, table.host_token, CommandRequest(line=line, revision=revision)
        )

    play('entrar ana "Ana"')
    return table, play


def test_a_table_still_in_play_shows_no_ending(service):
    hosted_by_ana(service)
    (mine,) = service.my_tables("conta-ana")
    assert (mine.phase, mine.ending) == ("running", None)


def test_a_lost_story_shows_the_defeat_in_the_list(service):
    _, play = hosted_by_ana(service)
    play("ferir ana 99")  # o único personagem cai: derrota, e a mesa se encerra sozinha
    (mine,) = service.my_tables("conta-ana")
    assert (mine.phase, mine.ending) == ("ended", "lost")


def test_a_won_story_shows_the_victory_in_the_list(service):
    _, play = hosted_by_ana(service)
    for line in (
        "ir floresta",
        "marco concluir chegada",
        "ir ruinas",
        "marco concluir pista",
        "ferir sacerdote 99",  # o último marco é derrotar o sacerdote
    ):
        play(line)
    (mine,) = service.my_tables("conta-ana")
    assert (mine.phase, mine.ending) == ("ended", "won")


def test_a_table_the_host_ended_with_the_story_open_shows_no_ending(service):
    table, _ = hosted_by_ana(service)
    revision = service.get_table(table.table_id, table.host_token).revision
    service.set_phase(
        table.table_id, table.host_token, LifecycleRequest(action="end", revision=revision)
    )
    (mine,) = service.my_tables("conta-ana")
    assert (mine.phase, mine.ending) == ("ended", None)


def test_pausing_and_resuming_keep_the_list_without_an_ending(service):
    table, _ = hosted_by_ana(service)
    for action in ("pause", "resume"):
        revision = service.get_table(table.table_id, table.host_token).revision
        service.set_phase(
            table.table_id, table.host_token, LifecycleRequest(action=action, revision=revision)
        )
        (mine,) = service.my_tables("conta-ana")
        assert mine.ending is None


def test_an_account_keeps_only_its_newest_ended_tables_in_the_server(storage):
    """Criar e encerrar sem parar não esgota o teto de mesas do servidor: as antigas são arquivadas."""
    service = _limited(storage, 2)
    created = []
    for _ in range(ENDED_KEPT_PER_HOST + 3):
        table = service.create_table(
            CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7),
            account_id="conta-ana",
        )
        end = LifecycleRequest(action="end", revision=table.table.revision)
        service.set_phase(table.table_id, table.host_token, end)
        created.append(table.table_id)

    active = [table_id for table_id in created if storage.exists(table_id)]

    # A última encerrou depois da última arrumação, que só acontece ao criar.
    assert active == created[-(ENDED_KEPT_PER_HOST + 1) :]
    assert all(storage.exists(table_id, scope="archived") for table_id in created[:2])


def test_a_full_server_still_archives_the_old_endings_before_refusing(tmp_path):
    full = ENDED_KEPT_PER_HOST + 2
    storage = make_storage(tmp_path / "cheio", max_tables=full)
    service = _limited(storage, 2)
    request = CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7)
    for _ in range(full):  # sem conta: nada se arruma sozinho enquanto o servidor enche
        table = service.create_table(request)
        end = LifecycleRequest(action="end", revision=table.table.revision)
        service.set_phase(table.table_id, table.host_token, end)
        # o assento passa à conta, como quem reivindica a mesa depois
        service.claim_seat(table.table_id, table.host_token, "conta-ana")

    service.create_table(request, account_id="conta-ana")

    assert storage.count() == ENDED_KEPT_PER_HOST + 1
