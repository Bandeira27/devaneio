import pytest

from devaneio.engine import (
    EngineError,
    add_character,
    apply_damage,
    change_resource,
    initial_state,
    set_resource,
)
from devaneio.rules import RuleSystem
from devaneio.schema import Campaign, GameState

SEED = 31


@pytest.fixture
def rules(rules_data) -> RuleSystem:
    rules_data["resources"] = [{"id": "STRESS", "name": "Estresse", "max": 10}]
    return RuleSystem.model_validate(rules_data)


@pytest.fixture
def campaign(campaign_data) -> Campaign:
    campaign_data["resources"] = [{"id": "FE", "name": "Fé", "min": -2, "max": 5, "default": 1}]
    return Campaign.model_validate(campaign_data)


@pytest.fixture
def state(campaign, rules) -> GameState:
    s = initial_state(campaign, rules, SEED)
    return add_character(s, campaign, rules, character_id="aria", name="Aria").state


def change(state, campaign, rules, by, *, who="aria", kind="character", resource="STRESS"):
    return change_resource(
        state,
        campaign,
        rules,
        target_kind=kind,
        target_id=who,
        resource_id=resource,
        by=by,
    )


def test_change_is_pure_and_logged(state, campaign, rules):
    result = change(state, campaign, rules, 3)
    assert state.characters["aria"].resources["STRESS"] == 0
    assert result.state.characters["aria"].resources["STRESS"] == 3
    assert (result.before, result.after) == (0, 3)
    assert result.text == "Estresse de Aria: 0 → 3 (+3)"
    event = result.state.events[-1]
    assert event.kind == "resource_changed"
    assert event.turn == state.turn
    assert event.data["resource_id"] == "STRESS"
    assert event.data["delta"] == 3
    assert event.data["mode"] == "change"
    assert event.data["target_kind"] == "character"
    assert result.state.rng_draws == state.rng_draws


def test_change_stops_at_the_limits(state, campaign, rules):
    up = change(state, campaign, rules, 25)
    assert up.after == 10
    assert up.state.events[-1].data["delta"] == 10
    down = change(state, campaign, rules, -4, resource="FE")
    assert down.after == -2


def test_a_change_that_hits_nothing_returns_the_same_state_without_event(state, campaign, rules):
    at_max = change(state, campaign, rules, 10).state
    result = change(at_max, campaign, rules, 1)
    assert result.state is at_max
    assert result.text == "Estresse de Aria já está em 10 (máximo); nada muda"


def test_npc_resources_change_too(state, campaign, rules):
    result = change(state, campaign, rules, 2, who="ferreiro", kind="npc", resource="FE")
    assert result.state.npcs["ferreiro"].resources["FE"] == 3
    assert result.text == "Fé de Bram: 1 → 3 (+2)"
    assert result.state.events[-1].data["npc_locations"] == {"ferreiro": "vila"}


def test_set_puts_a_value_within_the_limits(state, campaign, rules):
    result = set_resource(
        state,
        campaign,
        rules,
        target_kind="character",
        target_id="aria",
        resource_id="STRESS",
        value=7,
    )
    assert result.state.characters["aria"].resources["STRESS"] == 7
    assert result.state.events[-1].data["mode"] == "set"
    assert state.characters["aria"].resources["STRESS"] == 0


@pytest.mark.parametrize(
    ("call", "message"),
    [
        (lambda s, c, r: change(s, c, r, 0), r"diferente de zero"),
        (lambda s, c, r: change(s, c, r, 1, resource="MANA"), r"recurso 'MANA' não existe"),
        (lambda s, c, r: change(s, c, r, 1, who="ninguem"), r"personagem 'ninguem' não está"),
        (
            lambda s, c, r: set_resource(
                s, c, r, target_kind="character", target_id="aria", resource_id="STRESS", value=11
            ),
            r"Estresse vai de 0 a 10; 11 está fora",
        ),
    ],
)
def test_refusals_are_engine_errors(state, campaign, rules, call, message):
    with pytest.raises(EngineError, match=message):
        call(state, campaign, rules)


def test_a_dead_npc_has_no_resource_to_change(state, campaign, rules):
    dead = apply_damage(
        state, campaign, target_kind="npc", target_id="ferreiro", amount=99, source="x"
    ).state
    with pytest.raises(EngineError, match=r"npc 'ferreiro' está morto"):
        change(dead, campaign, rules, 1, who="ferreiro", kind="npc")


def set_to(state, campaign, rules, value, *, who="aria", kind="character", resource="STRESS"):
    return set_resource(
        state,
        campaign,
        rules,
        target_kind=kind,
        target_id=who,
        resource_id=resource,
        value=value,
    )


def test_set_is_pure_logs_the_change_and_rolls_nothing(state, campaign, rules):
    result = set_to(state, campaign, rules, 7)
    assert state.characters["aria"].resources["STRESS"] == 0
    assert len(result.state.events) == len(state.events) + 1
    assert result.text == "Estresse de Aria: 0 → 7 (+7)"
    event = result.state.events[-1]
    assert event.text == result.text
    assert event.data["target_id"] == "aria"
    assert event.data["before"] == 0
    assert event.data["after"] == 7
    assert event.data["delta"] == 7
    assert result.state.rng_draws == state.rng_draws


def test_setting_the_current_value_returns_the_same_state_without_event(state, campaign, rules):
    at_three = set_to(state, campaign, rules, 3).state
    result = set_to(at_three, campaign, rules, 3)
    assert result.state is at_three
    assert (result.before, result.after) == (3, 3)
    assert result.text == "Estresse de Aria já está em 3; nada muda"


def test_a_change_below_the_minimum_says_it_is_at_the_minimum(state, campaign, rules):
    at_min = change(state, campaign, rules, -9, resource="FE").state
    result = change(at_min, campaign, rules, -1, resource="FE")
    assert result.state is at_min
    assert result.text == "Fé de Aria já está em -2 (mínimo); nada muda"


def test_set_accepts_the_limits_and_refuses_just_past_them(state, campaign, rules):
    assert set_to(state, campaign, rules, -2, resource="FE").after == -2
    assert set_to(state, campaign, rules, 5, resource="FE").after == 5
    with pytest.raises(EngineError, match=r"Fé vai de -2 a 5; -3 está fora"):
        set_to(state, campaign, rules, -3, resource="FE")


def test_set_works_on_an_npc_and_records_where_it_is(state, campaign, rules):
    result = set_to(state, campaign, rules, 4, who="sacerdote", kind="npc")
    assert result.state.npcs["sacerdote"].resources["STRESS"] == 4
    assert state.npcs["sacerdote"].resources["STRESS"] == 0
    event = result.state.events[-1]
    assert event.data["target_kind"] == "npc"
    assert event.data["npc_locations"] == {"sacerdote": "ruinas"}


def test_a_dead_npc_cannot_have_a_resource_set_either(state, campaign, rules):
    dead = apply_damage(
        state, campaign, target_kind="npc", target_id="ferreiro", amount=99, source="x"
    ).state
    with pytest.raises(EngineError, match=r"npc 'ferreiro' está morto"):
        set_to(dead, campaign, rules, 1, who="ferreiro", kind="npc")


def test_an_unknown_npc_is_refused(state, campaign, rules):
    with pytest.raises(EngineError, match=r"npc 'ninguem' não está no estado"):
        change(state, campaign, rules, 1, who="ninguem", kind="npc")
