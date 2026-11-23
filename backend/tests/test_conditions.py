"""``holds``: as condições combinadas e as de recurso, lidas só do estado."""

import pytest
from pydantic import TypeAdapter

from devaneio.engine import add_character, apply_damage, holds, initial_state
from devaneio.schema import Campaign, Condition, GameState, ResourceAtLeast, walk_conditions

CONDITION = TypeAdapter(Condition)
SEED = 99
HERE = {"kind": "at_location", "location_id": "vila"}
AWAY = {"kind": "at_location", "location_id": "ruinas"}


def cond(data: dict) -> Condition:
    return CONDITION.validate_python(data)


@pytest.fixture
def campaign(campaign_data) -> Campaign:
    campaign_data["resources"] = [{"id": "FE", "name": "Fé", "max": 5, "default": 1}]
    campaign_data["npcs"][0]["resources"] = {"FE": 4}
    return Campaign.model_validate(campaign_data)


@pytest.fixture
def empty(campaign, rules) -> GameState:
    return initial_state(campaign, rules, SEED)


@pytest.fixture
def state(empty, campaign, rules) -> GameState:
    s = add_character(empty, campaign, rules, character_id="aria", name="Aria").state
    s = add_character(s, campaign, rules, character_id="zed", name="Zed").state
    s.characters["zed"].resources["FE"] = 3
    return s


@pytest.mark.parametrize(
    ("data", "expected"),
    [
        ({"kind": "any", "of": [AWAY, HERE]}, True),
        ({"kind": "any", "of": [AWAY, AWAY]}, False),
        ({"kind": "all", "of": [HERE, HERE]}, True),
        ({"kind": "all", "of": [HERE, AWAY]}, False),
        ({"kind": "not", "condition": AWAY}, True),
        ({"kind": "not", "condition": HERE}, False),
        (
            {
                "kind": "not",
                "condition": {"kind": "any", "of": [AWAY, {"kind": "all", "of": [HERE]}]},
            },
            False,
        ),
    ],
)
def test_combinators(state, data, expected):
    assert holds(cond(data), state) is expected


@pytest.mark.parametrize(
    ("data", "expected"),
    [
        ({"who": "any_character", "value": 3}, True),  # zed tem 3
        ({"who": "any_character", "value": 4}, False),
        ({"who": "every_character", "value": 1}, True),
        ({"who": "every_character", "value": 2}, False),  # aria tem 1
        ({"who": "npc", "npc_id": "ferreiro", "value": 4}, True),  # valor inicial da campanha
        ({"who": "npc", "npc_id": "ferreiro", "value": 5}, False),
        ({"who": "npc", "npc_id": "sacerdote", "value": 1}, True),  # default
    ],
)
def test_resource_at_least(state, data, expected):
    assert holds(cond({"kind": "resource_at_least", "resource": "FE", **data}), state) is expected


@pytest.mark.parametrize(
    ("data", "expected"),
    [
        ({"who": "any_character", "value": 1}, True),  # aria tem 1
        ({"who": "any_character", "value": 0}, False),
        ({"who": "every_character", "value": 3}, True),
        ({"who": "every_character", "value": 2}, False),  # zed tem 3
        ({"who": "npc", "npc_id": "ferreiro", "value": 4}, True),
        ({"who": "npc", "npc_id": "ferreiro", "value": 3}, False),
    ],
)
def test_resource_at_most(state, data, expected):
    assert holds(cond({"kind": "resource_at_most", "resource": "FE", **data}), state) is expected


def test_no_character_condition_holds_at_an_empty_table(empty):
    assert not holds(
        cond({"kind": "resource_at_most", "who": "every_character", "resource": "FE", "value": 5}),
        empty,
    )
    assert not holds(
        cond({"kind": "resource_at_least", "who": "any_character", "resource": "FE", "value": 0}),
        empty,
    )


def test_a_resource_nobody_carries_does_not_hold(state):
    unknown = ResourceAtLeast(
        kind="resource_at_least", who="npc", npc_id="ferreiro", resource="X", value=0
    )
    assert not holds(unknown, state)
    gone = ResourceAtLeast(
        kind="resource_at_least", who="npc", npc_id="ninguem", resource="FE", value=0
    )
    assert not holds(gone, state)


def test_a_fallen_npc_still_has_its_resource(state, campaign):
    down = apply_damage(
        state, campaign, target_kind="npc", target_id="ferreiro", amount=99, source="x"
    ).state
    assert holds(
        cond(
            {
                "kind": "resource_at_least",
                "who": "npc",
                "npc_id": "ferreiro",
                "resource": "FE",
                "value": 4,
            }
        ),
        down,
    )


def test_holds_does_not_touch_the_state(state):
    before = state.model_copy(deep=True)
    holds(cond({"kind": "not", "condition": {"kind": "any", "of": [HERE]}}), state)
    assert state == before


# --- walk_conditions: profundidade, negação e obrigatoriedade em combinações mistas ---------


def test_walk_marks_what_must_hold_in_mixed_combinations():
    conditions = [
        cond(
            {
                "kind": "all",
                "of": [
                    {
                        "kind": "any",
                        "of": [HERE, {"kind": "not", "condition": {"kind": "all", "of": [AWAY]}}],
                    },
                    {"kind": "all", "of": [AWAY]},
                ],
            }
        ),
        cond(HERE),
    ]
    visits = [
        (v.condition.kind, v.depth, v.negated, v.required) for v in walk_conditions(conditions)
    ]
    assert visits == [
        ("all", 1, False, True),
        ("any", 2, False, True),
        ("at_location", 3, False, False),  # ramo de any
        ("not", 3, False, False),
        ("all", 4, True, False),  # all dentro de not não volta a ser obrigatório
        ("at_location", 5, True, False),
        ("all", 2, False, True),
        ("at_location", 3, False, True),  # all dentro de all segue obrigatório
        ("at_location", 1, False, True),
    ]
