"""A ficha parametrizável: campos e kit do autor, o valor no personagem e o que cada papel vê."""

import json
from itertools import count

import pytest
from pydantic import ValidationError

from conftest import make_storage, open_for_play
from devaneio.engine import add_character, initial_state
from devaneio.rules import validate_state_against_rules
from devaneio.schema import Campaign, Character, GameState, validate_campaign
from devaneio.server import Catalog, TableService
from devaneio.server.models import CommandRequest, CreateTableRequest, JoinRequest, PlayerStateView

TOKENS = count(1)
FIELDS = [
    {"id": "classe", "name": "Classe", "kind": "choice", "options": ["Guerreiro", "Ladino"]},
    {"id": "historia", "name": "História", "kind": "note"},
    {"id": "segredo", "name": "Segredo", "kind": "text", "visible_to": "owner"},
    {"id": "tramas", "name": "Tramas", "kind": "text", "visible_to": "host"},
]


def field(**over) -> dict:
    return {"id": "classe", "name": "Classe", "kind": "text", **over}


def errors_of(data: dict) -> list[str]:
    return validate_campaign(Campaign.model_validate(data))


# --- o autor declara ---------------------------------------------------------------------


def test_a_campaign_without_sheet_or_kit_is_valid_and_has_none(campaign_data):
    campaign_data.pop("sheet", None)
    campaign_data.pop("starting_kit", None)
    old = Campaign.model_validate(campaign_data)
    assert (old.sheet, old.starting_kit) == ([], [])
    assert validate_campaign(old) == []


def test_fields_and_kit_round_trip_in_order(campaign_data):
    campaign_data["sheet"] = FIELDS
    campaign_data["starting_kit"] = ["corda", "tocha"]
    campaign = Campaign.model_validate(campaign_data)
    assert [f.id for f in campaign.sheet] == ["classe", "historia", "segredo", "tramas"]
    assert campaign.starting_kit == ["corda", "tocha"]
    assert validate_campaign(campaign) == []
    assert Campaign.model_validate_json(campaign.model_dump_json()) == campaign


def test_a_field_defaults_to_short_text_everyone_sees(campaign_data):
    campaign_data["sheet"] = [{"id": "alcunha", "name": "Alcunha"}]
    only = Campaign.model_validate(campaign_data).sheet[0]
    assert (only.kind, only.visible_to, only.options, only.max_length) == ("text", "all", [], None)


def test_duplicate_field_ids_are_reported(campaign_data):
    campaign_data["sheet"] = [field(), field(name="Outra")]
    assert any("sheet: id duplicado 'classe'" in e for e in errors_of(campaign_data))


@pytest.mark.parametrize(
    "bad",
    [
        field(kind="choice"),  # escolha sem opções
        field(kind="choice", options=[""]),
        field(kind="choice", options=["A", "A"]),
        field(kind="choice", options=["A" * 41]),
        field(kind="choice", options=[str(n) for n in range(13)]),
        field(kind="text", options=["A"]),  # opções só em escolha
        field(kind="choice", options=["A"], max_length=10),  # tamanho só em texto
        field(kind="text", max_length=81),
        field(kind="note", max_length=1001),
        field(kind="text", max_length=0),
        field(kind="foto"),
        field(visible_to="todos"),
        field(id="Classe"),
    ],
)
def test_a_malformed_field_is_a_structural_error(campaign_data, bad):
    campaign_data["sheet"] = [bad]
    with pytest.raises(ValidationError):
        Campaign.model_validate(campaign_data)


def test_the_limits_of_a_field_are_accepted_exactly(campaign_data):
    campaign_data["sheet"] = [
        field(id="a", kind="text", max_length=80),
        field(id="b", kind="note", max_length=1000),
        field(id="c", kind="choice", options=[str(n) for n in range(12)]),
    ]
    assert len(Campaign.model_validate(campaign_data).sheet) == 3


def test_the_sheet_has_a_field_ceiling(campaign_data):
    campaign_data["sheet"] = [field(id=f"campo-{n}") for n in range(13)]
    with pytest.raises(ValidationError):
        Campaign.model_validate(campaign_data)


@pytest.mark.parametrize("kit", [[""], [" tocha"], ["x" * 41], [f"item-{n}" for n in range(21)]])
def test_a_malformed_kit_is_a_structural_error(campaign_data, kit):
    campaign_data["starting_kit"] = kit
    with pytest.raises(ValidationError):
        Campaign.model_validate(campaign_data)


# --- o personagem nasce com o kit --------------------------------------------------------


def test_the_character_starts_with_the_authors_kit_before_what_was_asked(campaign_data, rules):
    campaign_data["starting_kit"] = ["corda", "tocha"]
    campaign = Campaign.model_validate(campaign_data)
    state = initial_state(campaign, rules, 5)
    result = add_character(
        state, campaign, rules, character_id="aria", name="Aria", inventory=["espada"]
    )
    assert result.character.inventory == ["corda", "tocha", "espada"]
    assert result.character.sheet == {}
    assert campaign.starting_kit == ["corda", "tocha"]
    assert state.characters == {}


def test_without_a_kit_the_inventory_is_what_was_asked(campaign, rules):
    state = initial_state(campaign, rules, 5)
    result = add_character(state, campaign, rules, character_id="aria", name="Aria")
    assert result.character.inventory == []


# --- partidas antigas e campanhas que mudam ----------------------------------------------


def test_a_saved_character_without_sheet_still_loads():
    old = {"id": "aria", "name": "Aria", "hp": 1, "max_hp": 1}
    assert Character.model_validate(old).sheet == {}


def test_a_character_sheet_value_has_a_hard_ceiling():
    base = {"id": "aria", "name": "Aria", "hp": 1, "max_hp": 1}
    assert Character.model_validate({**base, "sheet": {"historia": "x" * 1000}})
    with pytest.raises(ValidationError):
        Character.model_validate({**base, "sheet": {"historia": "x" * 1001}})
    with pytest.raises(ValidationError):
        Character.model_validate({**base, "sheet": {"Historia": "x"}})


def test_a_state_whose_sheet_no_longer_matches_the_campaign_is_still_valid(campaign, rules):
    # O autor tirou o campo "classe" e trocou as opções depois que a mesa existia: nada disso derruba a partida.
    state = initial_state(campaign, rules, 5)
    result = add_character(state, campaign, rules, character_id="aria", name="Aria")
    stale = result.state.model_copy(deep=True)
    stale.characters["aria"].sheet = {"classe": "Mago", "campo-que-sumiu": "x"}
    assert validate_state_against_rules(stale, rules, campaign) == []
    assert GameState.model_validate_json(stale.model_dump_json()) == stale


# --- o que cada papel vê -----------------------------------------------------------------


@pytest.fixture
def sheet_campaign(campaign_data) -> Campaign:
    campaign_data["sheet"] = FIELDS
    campaign_data["starting_kit"] = ["corda"]
    return Campaign.model_validate(campaign_data)


def _party(sheet_campaign, rules) -> GameState:
    state = initial_state(sheet_campaign, rules, 5)
    for who in ("bia", "caio"):
        state = add_character(
            state, sheet_campaign, rules, character_id=who, name=who.title()
        ).state
        state.characters[who].sheet = {
            "classe": "Ladino",
            "historia": f"Passado de {who}.",
            "segredo": f"Segredo de {who}.",
            "tramas": f"Trama de {who}.",
            "campo-que-sumiu": "resto",
        }
    return state


def test_a_player_sees_the_shared_fields_and_only_their_own_private_ones(sheet_campaign, rules):
    state = _party(sheet_campaign, rules)
    view = PlayerStateView.of(state, sheet_campaign, rules, frozenset({"bia"}))
    assert view.characters["bia"].sheet == {
        "classe": "Ladino",
        "historia": "Passado de bia.",
        "segredo": "Segredo de bia.",
    }
    assert view.characters["caio"].sheet == {"classe": "Ladino", "historia": "Passado de caio."}


def test_the_host_state_keeps_every_value(sheet_campaign, rules):
    state = _party(sheet_campaign, rules)
    assert state.characters["bia"].sheet["tramas"] == "Trama de bia."


# --- pela API ----------------------------------------------------------------------------


@pytest.fixture
def service(tmp_path, campaign_data):
    folder = tmp_path / "campanhas"
    folder.mkdir()
    campaign_data["sheet"] = FIELDS
    campaign_data["starting_kit"] = ["corda", "tocha"]
    (folder / "sombra-do-vale.json").write_text(json.dumps(campaign_data), encoding="utf-8")
    return TableService(
        Catalog(folder),
        make_storage(tmp_path / "mesas", max_tables=4),
        token_source=lambda: f"token-{next(TOKENS)}",
        invite_source=lambda: "convite",
    )


def _open(service):
    created = service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7)
    )
    open_for_play(service, created.table_id)
    token = service.join_table(
        created.table_id, JoinRequest(invite_code="convite", name="Bia")
    ).token
    revision = service.get_table(created.table_id, token).revision
    service.run_command(
        created.table_id, token, CommandRequest(line='entrar bia "Bia"', revision=revision)
    )
    return created.table_id, created.host_token, token


def test_rules_tell_the_player_the_fields_and_the_kit_they_may_see(service):
    table_id, host, bia = _open(service)
    player = service.get_rules(table_id, bia)
    assert [f.id for f in player.sheet] == ["classe", "historia", "segredo"]
    assert player.starting_kit == ["corda", "tocha"]
    assert [f.id for f in service.get_rules(table_id, host).sheet] == [
        "classe",
        "historia",
        "segredo",
        "tramas",
    ]
    classe = player.sheet[0]
    assert (classe.name, classe.kind, classe.options) == (
        "Classe",
        "choice",
        ["Guerreiro", "Ladino"],
    )
    assert player.sheet[1].max_length == 1000  # o teto do tipo, para a tela não adivinhar


def test_a_character_made_through_the_table_carries_the_kit(service):
    table_id, _, bia = _open(service)
    mine = service.get_table(table_id, bia).state.characters["bia"]
    assert mine.inventory == ["corda", "tocha"]
