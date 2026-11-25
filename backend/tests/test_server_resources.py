"""Recursos na mesa: quem vê o valor e as mudanças de cada um, e quem pode mudá-los."""

import json
from dataclasses import replace
from itertools import count

import pytest

from conftest import make_storage, open_for_play
from devaneio.server import ApiFailure, Catalog, TableService
from devaneio.server.models import CommandRequest, CreateTableRequest, JoinRequest
from devaneio.server.turns import hidden_for, hidden_from_everyone

TOKENS = count(1)
RESOURCES = [
    {"id": "FE", "name": "Fé", "max": 5},
    {"id": "STRESS", "name": "Estresse", "max": 10, "visible_to": "owner"},
    {"id": "SEGREDO", "name": "Segredo", "max": 3, "visible_to": "host"},
]


class Desk:
    """Uma mesa em andamento com a anfitriã Ana e os jogadores Bia e Caio, cada um com seu personagem."""

    def __init__(self, service):
        self.service = service
        created = service.create_table(
            CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7)
        )
        open_for_play(service, created.table_id)
        self.id, self.host = created.table_id, created.host_token
        self.bia = self.join("Bia")
        self.caio = self.join("Caio")

    def join(self, name):
        token = self.service.join_table(
            self.id, JoinRequest(invite_code="convite", name=name)
        ).token
        self.cmd(token, f'entrar {name.lower()} "{name}"')
        return token

    def cmd(self, token, line):
        revision = self.service.get_table(self.id, token).revision
        return self.service.run_command(
            self.id, token, CommandRequest(line=line, revision=revision)
        )

    def resource_texts(self, token):
        events = self.service.get_events(self.id, token, 0).events
        return [e.text for e in events if e.kind == "resource_changed"]


@pytest.fixture
def desk(tmp_path, campaign_data):
    folder = tmp_path / "campanhas"
    folder.mkdir()
    campaign_data["resources"] = RESOURCES
    (folder / "sombra-do-vale.json").write_text(json.dumps(campaign_data), encoding="utf-8")
    service = TableService(
        Catalog(folder),
        make_storage(tmp_path / "mesas", max_tables=4),
        token_source=lambda: f"token-{next(TOKENS)}",
        invite_source=lambda: "convite",
    )
    desk = Desk(service)
    for line in ("mudar bia FE +1", "mudar bia STRESS +2", "mudar bia SEGREDO +1"):
        desk.cmd(desk.host, line)
    return desk


def test_the_host_sees_every_resource_change(desk):
    assert desk.resource_texts(desk.host) == [
        "Fé de Bia: 0 → 1 (+1)",
        "Estresse de Bia: 0 → 2 (+2)",
        "Segredo de Bia: 0 → 1 (+1)",
    ]


def test_the_owner_sees_public_and_own_changes_but_not_host_only_ones(desk):
    assert desk.resource_texts(desk.bia) == [
        "Fé de Bia: 0 → 1 (+1)",
        "Estresse de Bia: 0 → 2 (+2)",
    ]


def test_another_player_sees_only_public_changes(desk):
    assert desk.resource_texts(desk.caio) == ["Fé de Bia: 0 → 1 (+1)"]


def test_the_state_each_one_gets_carries_only_the_resources_they_may_see(desk):
    host = desk.service.get_table(desk.id, desk.host).state.characters["bia"]
    own = desk.service.get_table(desk.id, desk.bia).state.characters["bia"]
    other = desk.service.get_table(desk.id, desk.caio).state.characters["bia"]
    assert host.resources == {"FE": 1, "STRESS": 2, "SEGREDO": 1}
    assert own.resources == {"FE": 1, "STRESS": 2}
    assert other.resources == {"FE": 1}


def test_npcs_show_players_only_public_resources(desk):
    npc = desk.service.get_table(desk.id, desk.bia).state.npcs["ferreiro"]
    assert npc.resources == {"FE": 0}


def test_what_goes_to_everyone_leaves_out_owner_and_host_changes(desk):
    session = desk.service.load_session(desk.id)
    hidden = hidden_from_everyone(session)
    texts = [e.text for i, e in enumerate(session.state.events) if i in hidden]
    assert "Estresse de Bia: 0 → 2 (+2)" in texts
    assert "Segredo de Bia: 0 → 1 (+1)" in texts
    assert "Fé de Bia: 0 → 1 (+1)" not in texts


@pytest.mark.parametrize("line", ["mudar bia FE +1", "definir caio FE 2"])
def test_only_the_host_changes_resources(desk, line):
    with pytest.raises(ApiFailure) as info:
        desk.cmd(desk.bia, line)
    assert (info.value.status, info.value.code) == (403, "forbidden")


def test_players_do_not_get_even_the_name_of_a_host_only_resource(desk):
    host = desk.service.get_rules(desk.id, desk.host)
    player = desk.service.get_rules(desk.id, desk.bia)
    assert [r.id for r in host.resources] == ["FE", "STRESS", "SEGREDO"]
    assert [r.id for r in player.resources] == ["FE", "STRESS"]
    assert player.resources[1].visible_to == "owner"


def test_an_npc_owner_resource_is_hidden_from_every_player_like_a_host_one(desk):
    desk.cmd(desk.host, "mudar ferreiro STRESS +3")
    assert "Estresse de Bram: 0 → 3 (+3)" in desk.resource_texts(desk.host)
    assert "Estresse de Bram: 0 → 3 (+3)" not in desk.resource_texts(desk.bia)
    assert "Estresse de Bram: 0 → 3 (+3)" not in desk.resource_texts(desk.caio)


def test_a_public_change_on_an_npc_out_of_sight_stays_hidden(desk):
    desk.cmd(desk.host, "mudar sacerdote FE +1")  # o sacerdote está nas ruínas, o grupo na vila
    assert "Fé de Irmão Vael: 0 → 1 (+1)" in desk.resource_texts(desk.host)
    assert "Fé de Irmão Vael: 0 → 1 (+1)" not in desk.resource_texts(desk.bia)


def test_a_change_of_a_resource_no_longer_declared_is_hidden_even_from_its_owner(desk):
    session = desk.service.load_session(desk.id)
    without = replace(session, campaign=session.campaign.model_copy(update={"resources": []}))
    changes = {i for i, e in enumerate(session.state.events) if e.kind == "resource_changed"}
    assert len(changes) == 3
    assert changes <= hidden_for("player", without, own=frozenset({"bia"}))
    assert hidden_for("host", without, own=frozenset()) == frozenset()


def test_a_players_command_answer_leaves_out_what_the_rules_did_out_of_their_sight(
    tmp_path, campaign_data
):
    campaign_data["resources"] = RESOURCES
    campaign_data["rules"] = [
        {
            "id": "sombra",
            "name": "Sombra",
            "on": {"event": "move", "to_location_id": "floresta"},
            "do": [
                {
                    "effect": "set_resource",
                    "target": "each_character",
                    "resource": "SEGREDO",
                    "to": "2",
                },
                {"effect": "change_disposition", "target": "npc", "npc_id": "ferreiro", "by": "-1"},
                {"effect": "give_item", "target": "each_character", "item": "galho"},
            ],
        }
    ]
    folder = tmp_path / "campanhas"
    folder.mkdir()
    (folder / "sombra-do-vale.json").write_text(json.dumps(campaign_data), encoding="utf-8")
    service = TableService(
        Catalog(folder),
        make_storage(tmp_path / "mesas", max_tables=4),
        token_source=lambda: f"token-{next(TOKENS)}",
        invite_source=lambda: "convite",
    )
    desk = Desk(service)
    answer = desk.cmd(desk.bia, "ir floresta")
    assert "Bia recebe galho" in answer.text  # o que todos veem continua na resposta
    assert "Segredo" not in answer.text
    assert "Disposição" not in answer.text
    assert "item_gained" in [e.kind for e in answer.events]
    host_kinds = [e.kind for e in desk.service.get_events(desk.id, desk.host, 0).events]
    assert "disposition_changed" in host_kinds
