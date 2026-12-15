"""A vida prevista na criação: o servidor avalia a fórmula, a tela não."""

import json
from itertools import count

import pytest

from conftest import make_storage, open_for_play
from devaneio.engine import EngineError, preview_max_hp
from devaneio.rules import RuleSystem
from devaneio.schema import Campaign
from devaneio.server import ApiFailure, Catalog, TableService
from devaneio.server.models import CharacterPreviewRequest, CreateTableRequest, JoinRequest

TOKENS = count(1)


def test_the_preview_follows_the_formula_with_the_chosen_attributes(campaign, rules):
    assert preview_max_hp(campaign, rules, {"FOR": 4}) == 14  # 6 + FOR * 2
    assert preview_max_hp(campaign, rules, {}) == 10  # o padrão de FOR é 2


def test_a_formula_with_dice_has_no_preview(campaign, rules_data):
    rules_data["max_hp"] = "2d6 + FOR"
    assert preview_max_hp(campaign, RuleSystem.model_validate(rules_data), {}) is None


def test_an_attribute_out_of_range_or_unknown_is_refused(campaign, rules):
    with pytest.raises(EngineError):
        preview_max_hp(campaign, rules, {"FOR": 99})
    with pytest.raises(EngineError):
        preview_max_hp(campaign, rules, {"XYZ": 1})


def test_the_preview_of_an_npc_follows_its_starting_resources(campaign_data, rules_data):
    rules_data["max_hp"] = "6 + FOR * 2 + FE"
    campaign_data["resources"] = [{"id": "FE", "name": "Fé", "max": 5, "default": 3}]
    rules = RuleSystem.model_validate(rules_data)
    campaign = Campaign.model_validate(campaign_data)
    assert preview_max_hp(campaign, rules, {}) == 13  # FE no padrão da campanha (3)
    assert preview_max_hp(campaign, rules, {"FOR": 3}, resources={"FE": 5}) == 17
    with pytest.raises(EngineError, match="'FEZ' não foi declarado"):
        preview_max_hp(campaign, rules, {}, resources={"FEZ": 1})
    with pytest.raises(EngineError, match="FE = 9 fora de"):
        preview_max_hp(campaign, rules, {}, resources={"FE": 9})


@pytest.fixture
def service(tmp_path, campaign_data):
    folder = tmp_path / "campanhas"
    folder.mkdir()
    (folder / "sombra-do-vale.json").write_text(json.dumps(campaign_data), encoding="utf-8")
    return TableService(
        Catalog(folder),
        make_storage(tmp_path / "mesas", max_tables=4),
        token_source=lambda: f"token-{next(TOKENS)}",
        invite_source=lambda: "convite",
    )


def test_the_route_answers_in_the_waiting_room_and_changes_nothing(service):
    created = service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7)
    )
    token = service.join_table(
        created.table_id, JoinRequest(invite_code="convite", name="Bia")
    ).token
    before = service.get_table(created.table_id, token)
    view = service.preview_character(
        created.table_id, token, CharacterPreviewRequest(attributes={"FOR": 3})
    )
    assert view.max_hp == 12
    after = service.get_table(created.table_id, token)
    assert after.revision == before.revision


def test_the_route_needs_a_player_and_valid_attributes(service):
    created = service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7)
    )
    open_for_play(service, created.table_id)
    request = CharacterPreviewRequest(attributes={"FOR": 99})
    with pytest.raises(ApiFailure) as caught:
        service.preview_character(created.table_id, created.host_token, request)
    assert (caught.value.status, caught.value.code) == (422, "command_refused")
    with pytest.raises(ApiFailure) as caught:
        service.preview_character(created.table_id, None, request)
    assert caught.value.status == 401
    with pytest.raises(ApiFailure) as caught:
        service.preview_character("0" * 16, created.host_token, request)
    assert caught.value.status == 404


def test_the_preview_does_not_mutate_its_input_and_is_repeatable(campaign, rules):
    attributes = {"FOR": 4}
    first = preview_max_hp(campaign, rules, attributes)
    assert attributes == {"FOR": 4}
    assert preview_max_hp(campaign, rules, attributes) == first  # sempre o mesmo, sem sorteio


def test_the_attribute_limits_are_inclusive(campaign, rules):
    low = rules.attributes[0]
    assert preview_max_hp(campaign, rules, {low.id: low.max}) is not None
    assert preview_max_hp(campaign, rules, {low.id: low.min}) is not None
    with pytest.raises(EngineError):
        preview_max_hp(campaign, rules, {low.id: low.max + 1})
    with pytest.raises(EngineError):
        preview_max_hp(campaign, rules, {low.id: low.min - 1})


def test_the_route_spends_no_draw_and_writes_nothing(service):
    created = service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7)
    )
    token = service.join_table(
        created.table_id, JoinRequest(invite_code="convite", name="Bia")
    ).token
    before = service.load_session(created.table_id).state
    service.preview_character(created.table_id, token, CharacterPreviewRequest(attributes={}))
    after = service.load_session(created.table_id).state
    assert after.rng_draws == before.rng_draws
    assert after == before
