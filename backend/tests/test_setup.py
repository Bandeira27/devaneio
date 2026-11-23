import pytest

from devaneio.engine import EngineError, initial_state, sync_resources
from devaneio.rng import Rng
from devaneio.rules import RuleSystem, validate_state_against_rules
from devaneio.schema import BeatStatus, Campaign, Character, validate_against_campaign


@pytest.fixture
def hero() -> Character:
    return Character(
        id="aria",
        name="Aria",
        attributes={"FOR": 2, "AGI": 3, "MEN": 1, "PRE": 2},
        hp=10,
        max_hp=10,
    )


def test_initial_state_is_coherent(campaign, rules, hero):
    state = initial_state(campaign, rules, 42, [hero])
    assert validate_against_campaign(state, campaign) == []
    assert validate_state_against_rules(state, rules, campaign) == []
    assert state.turn == 0
    assert state.rng_draws == 0
    assert state.rng_seed == 42
    assert state.current_location_id == campaign.start_location_id
    assert set(state.npcs) == {"ferreiro", "sacerdote"}
    assert state.npcs["sacerdote"].location_id == "ruinas"
    assert all(s is BeatStatus.PENDING for s in state.beats.values())
    assert state.characters == {"aria": hero}


def test_npc_attributes_merge_campaign_over_defaults(campaign, rules):
    state = initial_state(campaign, rules, 1)
    assert state.npcs["ferreiro"].attributes == {"FOR": 2, "AGI": 2, "MEN": 2, "PRE": 2}
    assert state.npcs["sacerdote"].attributes == {"FOR": 3, "AGI": 2, "MEN": 2, "PRE": 4}


def test_npc_hp_comes_from_max_hp_formula(campaign, rules):
    state = initial_state(campaign, rules, 1)
    assert rules.max_hp == "6 + FOR * 2"
    assert (state.npcs["ferreiro"].hp, state.npcs["ferreiro"].max_hp) == (10, 10)
    assert (state.npcs["sacerdote"].hp, state.npcs["sacerdote"].max_hp) == (12, 12)
    assert all(n.alive for n in state.npcs.values())
    assert (state.npcs["ferreiro"].disposition, state.npcs["sacerdote"].disposition) == (1, -3)


def test_dice_in_max_hp_consume_the_state_rng(campaign, rules_data):
    rules_data["max_hp"] = "1d6 + FOR"
    rules = RuleSystem.model_validate(rules_data)
    state = initial_state(campaign, rules, 7)
    rng = Rng(7)
    expected = [
        rng.roll(6) + 2,
        rng.roll(6) + 3,
    ]  # ferreiro FOR 2, sacerdote FOR 3 (ordem da campanha)
    assert [state.npcs["ferreiro"].max_hp, state.npcs["sacerdote"].max_hp] == expected
    assert state.rng_draws == 2
    assert initial_state(campaign, rules, 7) == state


def test_max_hp_below_one_is_an_error(campaign, rules_data):
    rules_data["max_hp"] = "FOR - 5"
    rules = RuleSystem.model_validate(rules_data)
    with pytest.raises(EngineError, match="max_hp de 'ferreiro' deu -3"):
        initial_state(campaign, rules, 1)


def test_npcs_carry_every_resource_with_campaign_values_over_defaults(campaign_data, rules_data):
    rules_data["resources"] = [{"id": "STRESS", "name": "Estresse", "max": 10, "default": 1}]
    campaign_data["resources"] = [{"id": "FE", "name": "Fé", "max": 5}]
    campaign_data["npcs"][1]["resources"] = {"FE": 4}
    campaign = Campaign.model_validate(campaign_data)
    state = initial_state(campaign, RuleSystem.model_validate(rules_data), 1)
    assert state.npcs["ferreiro"].resources == {"STRESS": 1, "FE": 0}
    assert state.npcs["sacerdote"].resources == {"STRESS": 1, "FE": 4}


def test_max_hp_formula_can_read_a_resource(campaign, rules_data):
    rules_data["resources"] = [{"id": "VIGOR", "name": "Vigor", "max": 9, "default": 5}]
    rules_data["max_hp"] = "VIGOR + FOR"
    state = initial_state(campaign, RuleSystem.model_validate(rules_data), 1)
    assert state.npcs["ferreiro"].max_hp == 7  # 5 + FOR 2


def test_sync_resources_adds_drops_and_clamps_without_mutating(campaign, rules_data, hero):
    old = initial_state(campaign, RuleSystem.model_validate(rules_data), 1, [hero])
    old.characters["aria"].resources = {"ANTIGO": 3, "STRESS": 15}
    rules_data["resources"] = [
        {"id": "STRESS", "name": "Estresse", "max": 10},
        {"id": "MANA", "name": "Mana", "max": 6, "default": 2},
    ]
    synced = sync_resources(old, campaign, RuleSystem.model_validate(rules_data))
    assert synced.characters["aria"].resources == {"STRESS": 10, "MANA": 2}
    assert synced.npcs["ferreiro"].resources == {"STRESS": 0, "MANA": 2}
    assert old.characters["aria"].resources == {"ANTIGO": 3, "STRESS": 15}


def test_sync_gives_an_npc_the_starting_value_the_campaign_declares(campaign_data, rules):
    old = initial_state(Campaign.model_validate(campaign_data), rules, 1)
    campaign_data["resources"] = [{"id": "FE", "name": "Fé", "max": 5, "default": 1}]
    campaign_data["npcs"][1]["resources"] = {"FE": 4}
    synced = sync_resources(old, Campaign.model_validate(campaign_data), rules)
    assert synced.npcs["sacerdote"].resources == {"FE": 4}
    assert synced.npcs["ferreiro"].resources == {"FE": 1}


def test_sync_clamps_npc_values_to_the_new_limits(campaign_data, rules):
    campaign_data["resources"] = [{"id": "FE", "name": "Fé", "max": 5}]
    old = initial_state(Campaign.model_validate(campaign_data), rules, 1)
    old.npcs["ferreiro"].resources["FE"] = 5
    campaign_data["resources"] = [{"id": "FE", "name": "Fé", "min": -3, "max": 2}]
    synced = sync_resources(old, Campaign.model_validate(campaign_data), rules)
    assert synced.npcs["ferreiro"].resources == {"FE": 2}


def test_sync_shares_nothing_with_the_saved_state(campaign, rules, hero):
    old = initial_state(campaign, rules, 1, [hero])
    synced = sync_resources(old, campaign, rules)
    synced.characters["aria"].attributes["FOR"] = 5
    synced.npcs["ferreiro"].attributes["FOR"] = 5
    assert old.characters["aria"].attributes["FOR"] == 2
    assert old.npcs["ferreiro"].attributes["FOR"] == 2
