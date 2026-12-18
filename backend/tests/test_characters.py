import pytest

from devaneio.engine import EngineError, add_character, initial_state
from devaneio.rng import Rng
from devaneio.rules import RuleSystem, validate_state_against_rules
from devaneio.schema import Campaign, GameState, validate_against_campaign


@pytest.fixture
def state(campaign, rules):
    return initial_state(campaign, rules, 5)


def test_add_character_fills_defaults_and_hp(state, rules, campaign):
    result = add_character(
        state,
        campaign,
        rules,
        character_id="aria",
        name="Aria",
        attributes={"FOR": 3, "AGI": 1},
        inventory=["espada"],
    )
    assert state.characters == {}
    assert state.events == []
    char = result.character
    assert char.attributes == {"FOR": 3, "AGI": 1, "MEN": 2, "PRE": 2}
    assert (char.hp, char.max_hp) == (12, 12)  # 6 + FOR * 2
    assert char.inventory == ["espada"]
    assert result.state.characters["aria"] == char
    assert result.text == "Aria entra na aventura (FOR 3, AGI 1, MEN 2, PRE 2; hp 12)."
    event = result.state.events[0]
    assert event.kind == "character_joined"
    assert event.data["max_hp"] == 12
    assert validate_state_against_rules(result.state, rules, campaign) == []
    assert validate_against_campaign(result.state, campaign) == []
    assert result.state.rng_draws == 0


def test_no_attributes_means_all_defaults(state, campaign, rules):
    result = add_character(state, campaign, rules, character_id="zed", name="Zed")
    assert result.character.attributes == {"FOR": 2, "AGI": 2, "MEN": 2, "PRE": 2}
    assert result.character.max_hp == 10


def test_duplicate_id(state, campaign, rules):
    once = add_character(state, campaign, rules, character_id="aria", name="Aria").state
    with pytest.raises(EngineError, match="personagem 'aria' já existe"):
        add_character(once, campaign, rules, character_id="aria", name="Outra Aria")


def test_invalid_attributes_are_reported_together(state, campaign, rules):
    with pytest.raises(EngineError) as info:
        add_character(
            state,
            campaign,
            rules,
            character_id="x",
            name="X",
            attributes={"FOR": 9, "XIS": 1, "AGI": 0},
        )
    msg = str(info.value)
    assert msg.startswith("personagem 'x': ")
    assert "atributo 'XIS' não existe no sistema" in msg
    assert "FOR = 9 fora de [1, 5]" in msg
    assert "AGI = 0 fora de [1, 5]" in msg


def test_invalid_id_is_an_engine_error(state, campaign, rules):
    with pytest.raises(EngineError, match="inválido"):
        add_character(state, campaign, rules, character_id="Aria Nova", name="Aria")


def test_dice_in_max_hp_consume_state_rng(campaign, rules_data):
    rules_data["max_hp"] = "2d6 + FOR"
    rules = RuleSystem.model_validate(rules_data)
    state = initial_state(campaign, rules, 11)  # dois NPCs: 4 sorteios
    assert state.rng_draws == 4
    result = add_character(
        state, campaign, rules, character_id="aria", name="Aria", attributes={"FOR": 3, "AGI": 1}
    )
    rng = Rng(11, draws=4)
    assert result.character.max_hp == rng.roll(6) + rng.roll(6) + 3
    assert result.state.rng_draws == 6
    assert (
        add_character(
            state,
            campaign,
            rules,
            character_id="aria",
            name="Aria",
            attributes={"FOR": 3, "AGI": 1},
        )
        == result
    )


def test_max_hp_below_one(state, campaign, rules_data):
    rules_data["max_hp"] = "FOR - 4"
    rules = RuleSystem.model_validate(rules_data)
    with pytest.raises(EngineError, match="max_hp de 'x' deu -2"):
        add_character(state, campaign, rules, character_id="x", name="X", attributes={"FOR": 2})


def test_initial_state_rejects_invalid_npc_attributes(campaign_data, rules):
    campaign_data["npcs"][0]["attributes"] = {"FOR": 7}
    with pytest.raises(EngineError, match="npc 'ferreiro': FOR = 7 fora de \\[1, 5\\]"):
        initial_state(Campaign.model_validate(campaign_data), rules, 1)


def test_state_roundtrips_after_join(state, campaign, rules):
    result = add_character(state, campaign, rules, character_id="aria", name="Aria")
    assert GameState.model_validate_json(result.state.model_dump_json()) == result.state


def test_a_new_character_carries_every_resource_at_its_default(campaign_data, rules_data):
    rules_data["resources"] = [{"id": "STRESS", "name": "Estresse", "max": 10}]
    campaign_data["resources"] = [{"id": "FE", "name": "Fé", "max": 5, "default": 3}]
    rules = RuleSystem.model_validate(rules_data)
    campaign = Campaign.model_validate(campaign_data)
    state = initial_state(campaign, rules, 1)
    result = add_character(state, campaign, rules, character_id="aria", name="Aria")
    assert result.character.resources == {"STRESS": 0, "FE": 3}
    assert validate_state_against_rules(result.state, rules, campaign) == []


# --- orçamento de pontos dos atributos (#92) ---------------------------------------------------


def _with_budget(rules_data: dict, budget: int | None) -> RuleSystem:
    data = {**rules_data, "attribute_budget": budget}
    return RuleSystem.model_validate(data)


def _join(state, campaign, rules, attributes):
    return add_character(
        state, campaign, rules, character_id="aria", name="Aria", attributes=attributes
    )


def test_the_default_system_asks_for_exactly_the_sum_of_the_defaults(rules):
    assert rules.attribute_budget == sum(a.default for a in rules.attributes) == 8


def test_a_character_must_spend_exactly_the_budget(state, campaign, rules):
    result = _join(state, campaign, rules, {"FOR": 3, "AGI": 3, "MEN": 1, "PRE": 1})
    assert sum(result.character.attributes.values()) == 8


def test_defaults_spend_the_budget_so_no_attributes_still_works(state, campaign, rules):
    result = add_character(state, campaign, rules, character_id="zed", name="Zed")
    assert sum(result.character.attributes.values()) == rules.attribute_budget


def test_partial_attributes_are_completed_with_defaults_before_counting(state, campaign, rules):
    # FOR 3 e AGI 1 somam 4; MEN e PRE entram com o padrão (2 + 2): 8
    assert _join(state, campaign, rules, {"FOR": 3, "AGI": 1}).character.attributes["MEN"] == 2


def test_spending_less_is_refused_with_how_many_points_are_left(state, campaign, rules):
    with pytest.raises(EngineError, match=r"personagem 'aria': .*faltam 2 pontos") as info:
        _join(state, campaign, rules, {"FOR": 2, "AGI": 2, "MEN": 1, "PRE": 1})
    assert "8" in str(info.value)


def test_spending_more_is_refused_with_how_many_points_are_over(state, campaign, rules):
    with pytest.raises(EngineError, match=r"personagem 'aria': .*passa 1 ponto\b"):
        _join(state, campaign, rules, {"FOR": 3, "AGI": 3, "MEN": 2, "PRE": 1})


def test_a_refused_character_changes_nothing(state, campaign, rules):
    with pytest.raises(EngineError):
        _join(state, campaign, rules, {"FOR": 5, "AGI": 5, "MEN": 5, "PRE": 5})
    assert state.characters == {}
    assert state.events == []
    assert state.rng_draws == 0


def test_a_system_without_a_budget_accepts_any_total(state, campaign, rules_data):
    rules = _with_budget(rules_data, None)
    result = _join(state, campaign, rules, {"FOR": 5, "AGI": 5, "MEN": 5, "PRE": 5})
    assert sum(result.character.attributes.values()) == 20


def test_out_of_range_and_unknown_attributes_are_reported_before_the_budget(state, campaign, rules):
    with pytest.raises(EngineError) as info:
        _join(state, campaign, rules, {"FOR": 9, "XIS": 1})
    assert "FOR = 9 fora de [1, 5]" in str(info.value)
    assert "atributo 'XIS' não existe no sistema" in str(info.value)


def test_npcs_are_not_held_to_the_budget(campaign_data, rules):
    npc = campaign_data["npcs"][0]
    npc["attributes"] = {"FOR": 5, "AGI": 5, "MEN": 5, "PRE": 5}
    campaign = Campaign.model_validate(campaign_data)
    state = initial_state(campaign, rules, 5)
    assert sum(state.npcs[npc["id"]].attributes.values()) == 20
