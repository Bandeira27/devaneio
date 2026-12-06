"""O jogador mexe na própria ficha pela API: quem pode, em que fase, o que cada um vê e o que vira evento."""

import json
from itertools import count

import pytest
from pydantic import ValidationError

from conftest import make_storage, open_for_play, save_session
from devaneio.engine import GameStatus
from devaneio.server import ApiFailure, Catalog, TableService
from devaneio.server.models import (
    CommandRequest,
    CreateTableRequest,
    InventoryEdit,
    JoinRequest,
    LifecycleRequest,
    SheetEdit,
)

TOKENS = count(1)
FIELDS = [
    {"id": "classe", "name": "Classe", "kind": "choice", "options": ["Guerreiro", "Ladino"]},
    {"id": "historia", "name": "História", "kind": "note"},
    {"id": "segredo", "name": "Segredo", "kind": "text", "visible_to": "owner"},
    {"id": "tramas", "name": "Tramas", "kind": "text", "visible_to": "host"},
]


class Desk:
    """A mesa da anfitriã Ana com Bia e Caio, cada um com o seu personagem."""

    def __init__(self, service, *, play=True):
        self.service = service
        created = service.create_table(
            CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7)
        )
        self.id, self.host = created.table_id, created.host_token
        if play:
            open_for_play(service, self.id)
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

    def phase(self, action):
        revision = self.service.get_table(self.id, self.host).revision
        self.service.set_phase(
            self.id, self.host, LifecycleRequest(action=action, revision=revision)
        )

    def sheet(self, token, who="bia", **values):
        return self.service.edit_sheet(self.id, token, who, SheetEdit(values=values))

    def bag(self, token, *items, who="bia"):
        return self.service.edit_inventory(self.id, token, who, InventoryEdit(items=list(items)))

    def mine(self, token, who="bia"):
        return self.service.get_table(self.id, token).state.characters[who]

    def texts(self, token):
        return [e.text for e in self.service.get_events(self.id, token, 0).events]


@pytest.fixture
def service(tmp_path, campaign_data):
    folder = tmp_path / "campanhas"
    folder.mkdir()
    campaign_data["sheet"] = FIELDS
    campaign_data["starting_kit"] = ["corda"]
    (folder / "sombra-do-vale.json").write_text(json.dumps(campaign_data), encoding="utf-8")
    return TableService(
        Catalog(folder),
        make_storage(tmp_path / "mesas", max_tables=4),
        token_source=lambda: f"token-{next(TOKENS)}",
        invite_source=lambda: "convite",
    )


@pytest.fixture
def desk(service):
    return Desk(service)


def refused(call, status, code):
    with pytest.raises(ApiFailure) as caught:
        call()
    assert (caught.value.status, caught.value.code) == (status, code)


# --- texto ----------------------------------------------------------------------------------


def test_a_player_writes_their_sheet_and_everyone_sees_only_a_generic_event(desk):
    before = desk.service.get_table(desk.id, desk.bia).revision
    result = desk.sheet(desk.bia, classe="Ladino", historia="Nasci no cais.\nFugi.")
    assert result.revision == before + 1
    assert result.text == "Bia atualizou a ficha."
    assert desk.mine(desk.bia).sheet == {"classe": "Ladino", "historia": "Nasci no cais.\nFugi."}
    for token in (desk.host, desk.caio):
        assert "Bia atualizou a ficha." in desk.texts(token)
        assert not any("cais" in text for text in desk.texts(token))


def test_each_player_reads_the_private_fields_only_where_the_rules_allow(desk):
    desk.sheet(desk.bia, classe="Ladino", segredo="Devo ao Conde.")
    assert desk.mine(desk.bia).sheet["segredo"] == "Devo ao Conde."
    assert desk.mine(desk.host).sheet["segredo"] == "Devo ao Conde."
    assert "segredo" not in desk.mine(desk.caio, "bia").sheet
    assert desk.mine(desk.caio, "bia").sheet == {"classe": "Ladino"}


def test_a_field_only_the_host_reads_is_refused_to_a_player_like_one_that_does_not_exist(desk):
    refused(lambda: desk.sheet(desk.bia, tramas="x"), 422, "command_refused")
    refused(lambda: desk.sheet(desk.bia, fantasma="x"), 422, "command_refused")


def test_the_host_writes_the_host_field_of_their_own_character(desk):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    desk.sheet(desk.host, who="ana", tramas="Cobra do Conde.")
    assert desk.mine(desk.host, "ana").sheet == {"tramas": "Cobra do Conde."}
    assert "tramas" not in desk.mine(desk.bia, "ana").sheet


def test_nobody_edits_someone_elses_character_not_even_the_host(desk):
    refused(lambda: desk.sheet(desk.caio, who="bia", classe="Ladino"), 403, "forbidden")
    refused(lambda: desk.sheet(desk.host, who="bia", classe="Ladino"), 403, "forbidden")
    refused(lambda: desk.bag(desk.caio, "tocha", who="bia"), 403, "forbidden")
    refused(lambda: desk.sheet(desk.bia, who="fantasma", classe="Ladino"), 403, "forbidden")
    assert desk.mine(desk.bia).sheet == {}


def test_an_edit_that_changes_nothing_logs_nothing(desk):
    first = desk.sheet(desk.bia, classe="Ladino")
    again = desk.sheet(desk.bia, classe="Ladino")
    assert again.revision == first.revision
    assert again.events == []


# --- inventário -------------------------------------------------------------------------------


def test_a_player_reorganizes_the_inventory_without_an_item_event(desk):
    result = desk.bag(desk.bia, "corda", "tocha", "mapa")
    assert desk.mine(desk.bia).inventory == ["corda", "tocha", "mapa"]
    assert result.text == "Bia reorganizou o inventário."
    kinds = [e.kind for e in desk.service.get_events(desk.id, desk.host, 0).events]
    assert "item_gained" not in kinds
    assert kinds[-1] == "character_edited"


def test_a_weapon_cannot_be_added_by_the_player(desk, rules):
    weapon = rules.weapons[-1]
    refused(lambda: desk.bag(desk.bia, "corda", weapon.id), 422, "command_refused")
    refused(lambda: desk.bag(desk.bia, "corda", weapon.name.upper()), 422, "command_refused")
    assert desk.mine(desk.bia).inventory == ["corda"]


# --- fase e acesso ----------------------------------------------------------------------------


def test_the_waiting_room_accepts_the_edit_and_a_paused_or_ended_table_does_not(service):
    waiting = Desk(service, play=False)
    waiting.sheet(waiting.bia, classe="Ladino")  # a sala de espera é onde se prepara o personagem
    waiting.bag(waiting.bia, "corda", "tocha")
    running = Desk(service)
    running.phase("pause")
    refused(lambda: running.sheet(running.bia, classe="Ladino"), 409, "paused")
    refused(lambda: running.bag(running.bia, "tocha"), 409, "paused")
    running.phase("resume")
    running.sheet(running.bia, classe="Ladino")
    running.phase("end")
    refused(lambda: running.sheet(running.bia, classe="Guerreiro"), 409, "ended")
    refused(lambda: running.bag(running.bia, "tocha"), 409, "ended")


def test_without_a_valid_token_or_table_the_answer_is_the_usual(desk):
    refused(
        lambda: desk.service.edit_sheet(desk.id, None, "bia", SheetEdit(values={})),
        401,
        "unauthorized",
    )
    refused(
        lambda: desk.service.edit_sheet(desk.id, "outro", "bia", SheetEdit(values={})),
        401,
        "unauthorized",
    )
    refused(
        lambda: desk.service.edit_sheet("0" * 16, desk.bia, "bia", SheetEdit(values={})),
        404,
        "table_not_found",
    )


# --- o corpo ----------------------------------------------------------------------------------


def test_the_text_is_cleaned_at_the_door_but_keeps_its_line_breaks():
    edit = SheetEdit(values={"historia": " Linha um\r\nLinha dois \n"})
    assert edit.values["historia"] == "Linha um\nLinha dois"
    for bad in ("a\u200bb", "a\x1b[31mb", f"a{chr(0x202E)}b", "a\tb"):
        with pytest.raises(ValidationError):
            SheetEdit(values={"historia": bad})


def test_the_items_are_cleaned_like_names_and_the_lists_have_ceilings():
    assert InventoryEdit(items=["  tocha   velha "]).items == ["tocha velha"]
    with pytest.raises(ValidationError):
        InventoryEdit(items=["a\nb"])
    with pytest.raises(ValidationError):
        InventoryEdit(items=[f"i{n}" for n in range(31)])
    with pytest.raises(ValidationError):
        SheetEdit(values={f"c{n}": "x" for n in range(13)})
    with pytest.raises(ValidationError):
        SheetEdit(values={"Classe": "x"})
    with pytest.raises(ValidationError):
        SheetEdit(values={"historia": "x" * 1001})


def test_the_bodies_accept_exactly_the_ceilings():
    assert len(InventoryEdit(items=[f"i{n}" for n in range(30)]).items) == 30
    assert len(SheetEdit(values={f"c{n}": "x" for n in range(12)}).values) == 12
    assert len(SheetEdit(values={"historia": "x" * 1000}).values["historia"]) == 1000
    assert InventoryEdit(items=["x" * 40]).items == ["x" * 40]
    with pytest.raises(ValidationError):
        InventoryEdit(items=["x" * 41])
    with pytest.raises(ValidationError):
        InventoryEdit(items=[""])
    with pytest.raises(ValidationError):
        InventoryEdit(items=["   "])


def test_a_full_note_and_a_full_bag_are_saved_through_the_service(desk):
    desk.sheet(desk.bia, historia="x" * 1000)
    assert len(desk.mine(desk.bia).sheet["historia"]) == 1000
    desk.bag(desk.bia, *[f"i{n}" for n in range(30)])
    assert len(desk.mine(desk.bia).inventory) == 30


def test_a_private_value_is_in_no_event_and_no_log_line_anyone_reads(desk):
    desk.sheet(desk.bia, segredo="Devo ao Conde.", classe="Ladino")
    desk.cmd(desk.host, 'entrar ana "Ana"')
    desk.sheet(desk.host, who="ana", tramas="Cobra do Conde.")
    for token in (desk.host, desk.bia, desk.caio):
        events = desk.service.get_events(desk.id, token, 0).events
        dumped = "".join(e.model_dump_json() for e in events)
        assert "Conde" not in dumped
        assert "Ladino" not in dumped


def test_the_command_result_of_the_editor_carries_no_field_value(desk):
    result = desk.sheet(desk.bia, segredo="Devo ao Conde.")
    assert "Conde" not in result.model_dump_json()
    assert "segredo" not in result.model_dump_json()


def test_a_value_of_a_field_the_author_removed_does_not_stop_the_table_from_opening(desk):
    session = desk.service.load_session(desk.id)
    state = session.state.model_copy(deep=True)
    state.characters["bia"].sheet = {"classe": "Ladino", "sumiu": "campo que o autor tirou"}
    save_session(desk.service, desk.id, session.__class__(**{**vars(session), "state": state}))
    desk.service.get_table(desk.id, desk.host)  # abre, sem tropeçar no valor órfão
    for token in (desk.bia, desk.caio):  # o jogador não lê o que a campanha não declara mais
        view = desk.service.get_table(desk.id, token)
        assert view.state.characters["bia"].sheet == {"classe": "Ladino"}
    desk.sheet(desk.bia, historia="Nova.")
    assert desk.service.load_session(desk.id).state.characters["bia"].sheet == {
        "classe": "Ladino",
        "sumiu": "campo que o autor tirou",
        "historia": "Nova.",
    }


def test_nothing_is_edited_once_the_game_is_over(desk):
    desk.cmd(desk.host, "ferir bia 99")
    desk.cmd(desk.host, "ferir caio 99")
    assert desk.service.get_table(desk.id, desk.bia).status is GameStatus.LOST
    refused(lambda: desk.sheet(desk.bia, classe="Ladino"), 409, "game_over")
    refused(lambda: desk.bag(desk.bia, "tocha"), 409, "game_over")
    assert desk.mine(desk.bia).sheet == {}


def test_a_refused_edit_does_not_write_anything(desk, rules):
    before = desk.service.get_table(desk.id, desk.bia).revision
    refused(lambda: desk.sheet(desk.bia, classe="Mago"), 422, "command_refused")
    refused(lambda: desk.bag(desk.bia, "corda", rules.weapons[-1].id), 422, "command_refused")
    after = desk.service.get_table(desk.id, desk.bia)
    assert after.revision == before
    assert after.state.characters["bia"].inventory == ["corda"]
