"""O Livro como a mesa o serve: o que o grupo já conheceu, sem o que é do anfitrião."""

from dataclasses import replace

import pytest

from conftest import open_for_play, save_session
from devaneio.engine import (
    apply_damage,
    change_disposition,
    initial_state,
    move,
    reveal_fact,
)
from devaneio.schema import Campaign
from devaneio.server import ApiFailure
from devaneio.server.models import BookView, CreateTableRequest, JoinRequest
from devaneio.server.models.book import BookLocation, BookNpc
from test_server_app import bearer, make_service


@pytest.fixture
def service(tmp_path):
    return make_service(tmp_path)


@pytest.fixture
def created(service):
    created = service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7)
    )
    open_for_play(service, created.table_id)
    return created


def join(service, created, name="Bia"):
    return service.join_table(created.table_id, JoinRequest(invite_code="convite-fixo", name=name))


def walk(service, created, *places):
    """O grupo anda pelos locais (o motor valida as saídas) e a mesa guarda o novo estado."""
    session = service.load_session(created.table_id)
    state = session.state
    for place in places:
        state = move(state, session.campaign, to_location_id=place).state
    save_session(service, created.table_id, replace(session, state=state))


def test_a_new_table_knows_only_the_first_scene(service, created):
    joined = join(service, created)
    book = service.get_book(created.table_id, bearer(joined.token))
    assert isinstance(book, BookView)
    assert [(loc.id, loc.name, loc.current) for loc in book.locations] == [
        ("vila", "Vila de Pedra Alta", True)
    ]
    assert [(n.id, n.name, n.here) for n in book.npcs] == [("ferreiro", "Bram", True)]
    assert book.npcs[0].description  # o NPC conhecido tem a descrição pública
    assert book.facts == []


def test_the_book_remembers_after_the_group_leaves(service, created):
    walk(service, created, "floresta", "ruinas")
    joined = join(service, created)
    book = service.get_book(created.table_id, bearer(joined.token))
    assert [(loc.id, loc.current) for loc in book.locations] == [
        ("vila", False),
        ("floresta", False),
        ("ruinas", True),
    ]
    assert [(n.id, n.here) for n in book.npcs] == [("ferreiro", False), ("sacerdote", True)]


def test_a_place_the_group_never_went_is_not_in_the_book(service, created):
    joined = join(service, created)
    book = service.get_book(created.table_id, bearer(joined.token))
    assert "floresta" not in {loc.id for loc in book.locations}
    assert "sacerdote" not in {n.id for n in book.npcs}


def test_an_old_save_without_the_memory_still_shows_the_current_scene(service, created):
    session = service.load_session(created.table_id)
    state = session.state.model_copy(update={"known_locations": {}, "known_npcs": {}})
    save_session(service, created.table_id, replace(session, state=state))
    joined = join(service, created)
    book = service.get_book(created.table_id, bearer(joined.token))
    assert [loc.id for loc in book.locations] == ["vila"]
    assert [n.id for n in book.npcs] == ["ferreiro"]


def test_hostile_is_only_said_of_who_is_here(service, created):
    session = service.load_session(created.table_id)
    state = change_disposition(session.state, session.campaign, npc_id="ferreiro", by=-5).state
    save_session(service, created.table_id, replace(session, state=state))
    joined = join(service, created)
    here = service.get_book(created.table_id, bearer(joined.token))
    assert [(n.id, n.hostile) for n in here.npcs] == [("ferreiro", True)]
    walk(service, created, "floresta")
    away = service.get_book(created.table_id, bearer(joined.token))
    assert [(n.id, n.here, n.hostile) for n in away.npcs] == [("ferreiro", False, False)]


def test_a_fallen_npc_is_not_hostile_and_the_book_says_so(service, created):
    session = service.load_session(created.table_id)
    state = change_disposition(session.state, session.campaign, npc_id="ferreiro", by=-5).state
    state = apply_damage(
        state, session.campaign, target_kind="npc", target_id="ferreiro", amount=99, source="x"
    ).state
    save_session(service, created.table_id, replace(session, state=state))
    joined = join(service, created)
    book = service.get_book(created.table_id, bearer(joined.token))
    assert [(n.id, n.here, n.hostile, n.fallen) for n in book.npcs] == [
        ("ferreiro", True, False, True)
    ]
    seen = service.get_table(created.table_id, joined.token).state.npcs["ferreiro"]
    assert (seen.alive, seen.hostile) == (False, False)


def test_beats_and_facts_follow_what_olhar_shows(service, created):
    session = service.load_session(created.table_id)
    revealed = reveal_fact(session.state, session.campaign, fact_id="ferreiro-segredo").state
    save_session(service, created.table_id, replace(session, state=revealed))
    joined = join(service, created)
    book = service.get_book(created.table_id, bearer(joined.token))
    assert [f.id for f in book.facts] == ["ferreiro-segredo"]
    assert [b.id for b in book.beats] == ["chegada"]  # só os que já começaram


def test_the_book_never_carries_what_belongs_to_the_host(campaign, rules):
    secret = campaign.model_copy(
        update={
            "npcs": [n.model_copy(update={"private_notes": ["NOTA-NPC"]}) for n in campaign.npcs],
            "locations": [
                loc.model_copy(update={"private_notes": ["NOTA-LOCAL"]})
                for loc in campaign.locations
            ],
            "factions": [
                f.model_copy(update={"private_notes": ["NOTA-FACCAO"]}) for f in campaign.factions
            ],
        }
    )
    state = initial_state(secret, rules, 1)
    state = move(state, secret, to_location_id="floresta").state
    state = move(state, secret, to_location_id="ruinas").state
    dumped = BookView.of(secret, state, rules).model_dump_json()
    for text in ("NOTA-NPC", "NOTA-LOCAL", "NOTA-FACCAO"):
        assert text not in dumped
    for faction in secret.factions:
        assert faction.name not in dumped
        for goal in faction.goals:
            assert goal not in dumped
    for fact in secret.facts:
        assert fact.text not in dumped  # nenhum foi revelado
    # Lista fechada: um campo novo no Livro exige decidir, aqui, que o jogador pode lê-lo.
    assert set(BookView.model_fields) == {"locations", "npcs", "beats", "facts", "lore"}
    assert set(BookLocation.model_fields) == {"id", "name", "description", "current"}
    assert set(BookNpc.model_fields) == {"id", "name", "description", "here", "hostile", "fallen"}


def test_the_chronicle_is_public_and_in_the_authors_order(campaign, rules):
    pages = [
        {"id": "queda", "title": "A queda", "text": "O reino caiu."},
        {"id": "culto", "title": "O culto", "text": "Nasceu depois."},
    ]
    told = Campaign.model_validate({**campaign.model_dump(), "lore": pages})
    book = BookView.of(told, initial_state(told, rules, 1), rules)
    assert [(p.id, p.title, p.text) for p in book.lore] == [
        ("queda", "A queda", "O reino caiu."),
        ("culto", "O culto", "Nasceu depois."),
    ]
    bare = Campaign.model_validate({**campaign.model_dump(), "lore": []})
    assert BookView.of(bare, initial_state(bare, rules, 1), rules).lore == []


def test_the_host_reads_the_same_book(service, created):
    joined = join(service, created)
    assert service.get_book(created.table_id, bearer(created.host_token)) == service.get_book(
        created.table_id, bearer(joined.token)
    )


def test_the_book_needs_a_known_table_and_a_valid_token(service, created):
    with pytest.raises(ApiFailure) as no_token:
        service.get_book(created.table_id, None)
    assert (no_token.value.status, no_token.value.code) == (401, "unauthorized")
    with pytest.raises(ApiFailure) as wrong:
        service.get_book(created.table_id, "token-que-nao-existe")
    assert wrong.value.status == 401
    with pytest.raises(ApiFailure) as missing:
        service.get_book("nao-existe", "x")
    assert (missing.value.status, missing.value.code) == (404, "table_not_found")
