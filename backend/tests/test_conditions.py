"""``holds``: as condições combinadas e as de recurso, lidas só do estado."""

import pytest
from pydantic import TypeAdapter, ValidationError

from devaneio.engine import add_character, apply_damage, holds, initial_state
from devaneio.engine.conditions import rule_holds
from devaneio.schema import (
    BeatStatus,
    Campaign,
    Condition,
    GameState,
    ResourceAtLeast,
    RuleCondition,
    walk_conditions,
)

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
def test_combinators(state, data, expected, rules):
    assert holds(cond(data), state, rules) is expected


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
def test_resource_at_least(state, data, expected, rules):
    assert (
        holds(cond({"kind": "resource_at_least", "resource": "FE", **data}), state, rules)
        is expected
    )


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
def test_resource_at_most(state, data, expected, rules):
    assert (
        holds(cond({"kind": "resource_at_most", "resource": "FE", **data}), state, rules)
        is expected
    )


def test_no_character_condition_holds_at_an_empty_table(empty, rules):
    assert not holds(
        cond({"kind": "resource_at_most", "who": "every_character", "resource": "FE", "value": 5}),
        empty,
        rules,
    )
    assert not holds(
        cond({"kind": "resource_at_least", "who": "any_character", "resource": "FE", "value": 0}),
        empty,
        rules,
    )


def test_a_resource_nobody_carries_does_not_hold(state, rules):
    unknown = ResourceAtLeast(
        kind="resource_at_least", who="npc", npc_id="ferreiro", resource="X", value=0
    )
    assert not holds(unknown, state, rules)
    gone = ResourceAtLeast(
        kind="resource_at_least", who="npc", npc_id="ninguem", resource="FE", value=0
    )
    assert not holds(gone, state, rules)


def test_a_fallen_npc_still_has_its_resource(state, campaign, rules):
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
        rules,
    )


def test_holds_does_not_touch_the_state(state, rules):
    before = state.model_copy(deep=True)
    holds(cond({"kind": "not", "condition": {"kind": "any", "of": [HERE]}}), state, rules)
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


# --- rule_holds: as condições das regras, com quem o evento afeta (actor) ------------------

RULE_CONDITION = TypeAdapter(RuleCondition)


def fe(who: str, value: int, kind: str = "resource_at_least", **extra) -> dict:
    return {"kind": kind, "who": who, "resource": "FE", "value": value, **extra}


@pytest.mark.parametrize(
    ("data", "actor", "expected"),
    [
        (fe("actor", 3), ("character", "zed"), True),  # zed tem 3
        (fe("actor", 3), ("character", "aria"), False),  # aria tem 1
        (fe("actor", 4), ("npc", "ferreiro"), True),
        (fe("actor", 2, "resource_at_most"), ("npc", "ferreiro"), False),
        (fe("actor", 0), None, False),  # sem actor, condição de actor não vale
        (fe("actor", 0), ("character", "ninguem"), False),
        (fe("any_character", 3), None, True),  # sem actor, o resto vale como em holds
        (HERE, None, True),
        ({"kind": "any", "of": [fe("actor", 9), fe("actor", 3)]}, ("character", "zed"), True),
        ({"kind": "any", "of": [fe("actor", 9), AWAY]}, ("character", "zed"), False),
        ({"kind": "all", "of": [fe("actor", 3), HERE]}, ("character", "zed"), True),
        ({"kind": "all", "of": [fe("actor", 3), HERE]}, ("character", "aria"), False),
        ({"kind": "not", "condition": fe("actor", 3)}, ("character", "aria"), True),
        ({"kind": "not", "condition": fe("actor", 3)}, ("character", "zed"), False),
    ],
)
def test_rule_holds_resolves_actor_and_combinators(state, data, actor, expected, rules):
    assert rule_holds(RULE_CONDITION.validate_python(data), state, rules, actor) is expected


# --- fato, item, humor, o ponto do marco e atributo ------------------------------------------


def revealed(fact_id: str) -> dict:
    return {"kind": "fact_revealed", "fact_id": fact_id}


def test_fact_revealed_holds_only_for_a_fact_already_public(state, rules):
    state.revealed_facts["ferreiro-segredo"] = 0
    assert holds(cond(revealed("ferreiro-segredo")), state, rules)
    assert not holds(cond(revealed("sacerdote-segredo")), state, rules)


@pytest.mark.parametrize(
    ("disposition", "expected"),
    [(-3, True), (-2, False), (5, False)],  # o sistema diz: abaixo de -2, ataca
)
def test_npc_hostile_follows_the_threshold_of_the_system(state, rules, disposition, expected):
    state.npcs["ferreiro"].disposition = disposition
    hostile = cond({"kind": "npc_hostile", "npc_id": "ferreiro"})
    assert holds(hostile, state, rules) is expected


def test_a_fallen_or_unknown_npc_is_not_hostile(state, campaign, rules):
    hostile = cond({"kind": "npc_hostile", "npc_id": "sacerdote"})
    assert holds(hostile, state, rules)
    down = apply_damage(
        state, campaign, target_kind="npc", target_id="sacerdote", amount=99, source="x"
    ).state
    assert not holds(hostile, down, rules)
    assert not holds(cond({"kind": "npc_hostile", "npc_id": "ninguem"}), state, rules)


@pytest.mark.parametrize(
    ("status", "kind"),
    [
        (BeatStatus.PENDING, None),
        (BeatStatus.ACTIVE, "beat_active"),
        (BeatStatus.DONE, "beat_done"),
        (BeatStatus.FAILED, "beat_failed"),
    ],
)
def test_each_point_of_a_beat_has_its_own_condition(state, rules, status, kind):
    state.beats["pista"] = status
    holding = [
        k
        for k in ("beat_active", "beat_done", "beat_failed")
        if holds(cond({"kind": k, "beat_id": "pista"}), state, rules)
    ]
    assert holding == ([kind] if kind else [])


@pytest.mark.parametrize(
    ("bags", "someone", "everyone"),
    [
        ({"aria": ["Corda"], "zed": []}, True, False),
        ({"aria": ["Corda"], "zed": ["adaga", "Corda"]}, True, True),
        ({"aria": ["corda"], "zed": []}, False, False),  # o inventário guarda o texto exato
    ],
)
def test_carries_item(state, rules, bags, someone, everyone):
    for who, items in bags.items():
        state.characters[who].inventory = items
    rope = {"kind": "carries_item", "item": "Corda"}
    assert holds(cond({**rope, "who": "any_character"}), state, rules) is someone
    assert holds(cond({**rope, "who": "every_character"}), state, rules) is everyone


@pytest.mark.parametrize(
    ("data", "expected"),
    [
        ({"kind": "attribute_at_least", "who": "any_character", "value": 3}, True),
        ({"kind": "attribute_at_least", "who": "any_character", "value": 4}, False),
        ({"kind": "attribute_at_least", "who": "every_character", "value": 1}, True),
        ({"kind": "attribute_at_least", "who": "every_character", "value": 2}, False),
        ({"kind": "attribute_at_most", "who": "any_character", "value": 1}, True),
        ({"kind": "attribute_at_most", "who": "any_character", "value": 0}, False),
        ({"kind": "attribute_at_most", "who": "every_character", "value": 3}, True),
        ({"kind": "attribute_at_most", "who": "every_character", "value": 2}, False),
    ],
)
def test_attribute_bounds(state, rules, data, expected):
    state.characters["aria"].attributes["FOR"] = 1
    state.characters["zed"].attributes["FOR"] = 3
    assert holds(cond({"attribute": "FOR", **data}), state, rules) is expected


def test_an_attribute_nobody_has_does_not_hold(state, rules):
    unknown = {"kind": "attribute_at_least", "who": "any_character", "attribute": "X", "value": 0}
    assert not holds(cond(unknown), state, rules)


@pytest.mark.parametrize(
    "data",
    [
        {"kind": "carries_item", "who": "every_character", "item": "Corda"},
        {"kind": "attribute_at_most", "who": "every_character", "attribute": "FOR", "value": 9},
    ],
)
def test_every_character_does_not_hold_at_an_empty_table(empty, rules, data):
    assert not holds(cond(data), empty, rules)


@pytest.mark.parametrize("kind", ["carries_item", "attribute_at_least"])
@pytest.mark.parametrize("who", ["npc", "actor"])
def test_beats_and_facts_only_ask_items_and_attributes_of_characters(kind, who):
    fields = {"item": "Corda"} if kind == "carries_item" else {"attribute": "FOR", "value": 1}
    with pytest.raises(ValidationError, match="who"):
        cond({"kind": kind, "who": who, **fields})


@pytest.mark.parametrize(
    ("actor", "expected"),
    [
        (("character", "zed"), True),
        (("character", "aria"), False),
        (("character", "ninguem"), False),
        # NPC não tem inventário, e os atributos dele os jogadores não veem.
        (("npc", "ferreiro"), False),
        (None, False),
    ],
)
@pytest.mark.parametrize(
    "data",
    [
        {"kind": "carries_item", "who": "actor", "item": "Corda"},
        {"kind": "attribute_at_least", "who": "actor", "attribute": "FOR", "value": 3},
    ],
)
def test_items_and_attributes_of_the_actor(state, rules, data, actor, expected):
    state.characters["zed"].inventory = ["Corda"]
    state.characters["zed"].attributes["FOR"] = 3
    state.characters["aria"].attributes["FOR"] = 1
    state.npcs["ferreiro"].attributes["FOR"] = 5
    assert rule_holds(RULE_CONDITION.validate_python(data), state, rules, actor) is expected


def test_a_rule_asks_items_and_attributes_of_the_group_like_a_beat(state, rules):
    state.characters["zed"].inventory = ["Corda"]
    rope = {"kind": "carries_item", "who": "any_character", "item": "Corda"}
    assert rule_holds(RULE_CONDITION.validate_python(rope), state, rules, None)
