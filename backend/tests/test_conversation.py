"""``conversation``: o histórico com um NPC, derivado dos eventos ``talk`` (sem estado próprio)."""

import pytest

from devaneio.engine import Exchange, add_character, conversation, initial_state, talk
from devaneio.rules import RuleSystem
from devaneio.schema import Campaign

TOPICS = [
    {"id": f"t{i}", "label": f"Assunto {i}", "text": f"Resposta {i}.", "once": False}
    for i in range(5)
]


@pytest.fixture
def world(campaign_data, rules_data):
    next(n for n in campaign_data["npcs"] if n["id"] == "ferreiro")["talk"] = {
        "mode": "lines",
        "topics": TOPICS,
    }
    campaign = Campaign.model_validate(campaign_data)
    rules = RuleSystem.model_validate(rules_data)
    state = initial_state(campaign, rules, 3)
    for who in ("aria", "borin"):
        state = add_character(state, campaign, rules, character_id=who, name=who.title()).state
    return campaign, rules, state


def say(world_, who, topic):
    campaign, rules, state = world_
    new = talk(state, campaign, rules, character_id=who, npc_id="ferreiro", topic_id=topic).state
    return campaign, rules, new


def test_no_talk_means_no_history(world):
    assert conversation(world[2], "ferreiro") == []


def test_the_history_lists_the_exchanges_in_order(world):
    world = say(say(world, "aria", "t0"), "borin", "t1")
    history = conversation(world[2], "ferreiro")
    assert history == [
        Exchange(
            turn=0,
            character_id="aria",
            topic_id="t0",
            said="Assunto 0",
            reply="Resposta 0.",
            passed=True,
        ),
        Exchange(
            turn=0,
            character_id="borin",
            topic_id="t1",
            said="Assunto 1",
            reply="Resposta 1.",
            passed=True,
        ),
    ]


def test_it_can_be_narrowed_to_one_character(world):
    world = say(say(world, "aria", "t0"), "borin", "t1")
    assert [x.topic_id for x in conversation(world[2], "ferreiro", character_id="borin")] == ["t1"]


def test_only_the_last_exchanges_are_kept_by_the_limit(world):
    for topic in ("t0", "t1", "t2", "t3"):
        world = say(world, "aria", topic)
    assert [x.topic_id for x in conversation(world[2], "ferreiro", limit=2)] == ["t2", "t3"]


def test_other_npcs_and_other_events_stay_out(world):
    state = say(world, "aria", "t0")[2]
    assert conversation(state, "sacerdote") == []
