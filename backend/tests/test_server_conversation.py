"""A conversa com um NPC como a mesa a serve: o histórico público, os tópicos abertos e o que não vaza."""

import pytest

from conftest import open_for_play
from devaneio.server import ApiFailure
from devaneio.server.models import (
    CommandRequest,
    ConversationView,
    CreateTableRequest,
    JoinRequest,
)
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


@pytest.fixture
def player(service, created):
    joined = service.join_table(
        created.table_id, JoinRequest(invite_code="convite-fixo", name="Bia")
    )
    speak(service, created, joined, 'entrar bia "Bia"')
    return joined


def read(service, created, token, npc_id="ferreiro"):
    return service.get_conversation(created.table_id, bearer(token), npc_id)


def speak(service, created, joined, line):
    table = service.get_table(created.table_id, bearer(joined.token))
    return service.run_command(
        created.table_id,
        bearer(joined.token),
        CommandRequest(line=line, revision=table.revision),
    )


def test_before_anyone_talks_the_view_only_offers_the_open_topics(service, created, player):
    view = read(service, created, player.token)
    assert isinstance(view, ConversationView)
    assert (view.npc_id, view.npc_name, view.mode, view.here) == ("ferreiro", "Bram", "both", True)
    assert [t.id for t in view.open_topics] == ["oficio", "irmao"]
    # O assunto com teste diz qual perícia pede (pelo nome); o sem teste, nenhuma.
    assert [(t.id, t.check_skill) for t in view.open_topics] == [
        ("oficio", None),
        ("irmao", "Persuadir"),
    ]
    assert view.exchanges == []


def test_a_talk_enters_the_history_and_closes_a_once_topic(service, created, player):
    speak(service, created, player, "falar ferreiro oficio")
    speak(service, created, player, "falar ferreiro irmao")
    view = read(service, created, player.token)
    assert [(x.character_name, x.topic_id) for x in view.exchanges] == [
        ("Bia", "oficio"),
        ("Bia", "irmao"),
    ]
    assert view.exchanges[0].said == "Perguntar do ofício"
    assert view.exchanges[0].reply.startswith("Forjo")
    assert "oficio" in {t.id for t in view.open_topics}  # o ofício não é de uma vez só
    # passou: o `once` fecha; falhou: fecha pelo resto do turno. Nos dois casos não está aberto agora.
    assert "irmao" not in {t.id for t in view.open_topics}


def test_the_whole_group_and_the_host_read_the_same_history(service, created, player):
    speak(service, created, player, "falar ferreiro oficio")
    assert read(service, created, created.host_token) == read(service, created, player.token)


def test_an_npc_the_group_never_met_is_not_found_for_a_player(service, created, player):
    for npc_id in ("sacerdote", "fantasma"):
        with pytest.raises(ApiFailure) as refused:
            read(service, created, player.token, npc_id)
        assert (refused.value.status, refused.value.code) == (404, "npc_not_found")


def test_the_host_reads_an_npc_the_group_did_not_meet_but_cannot_invent_one(service, created):
    view = read(service, created, created.host_token, "sacerdote")
    assert (view.npc_name, view.here, view.exchanges) == ("Irmão Vael", False, [])
    assert view.open_topics == []  # longe do grupo, nada a conversar
    with pytest.raises(ApiFailure) as refused:
        read(service, created, created.host_token, "fantasma")
    assert refused.value.code == "npc_not_found"


def test_it_needs_a_known_table_and_a_valid_token(service, created):
    with pytest.raises(ApiFailure) as no_token:
        service.get_conversation(created.table_id, None, "ferreiro")
    assert (no_token.value.status, no_token.value.code) == (401, "unauthorized")
    with pytest.raises(ApiFailure) as missing:
        service.get_conversation("nao-existe", "x", "ferreiro")
    assert (missing.value.status, missing.value.code) == (404, "table_not_found")
