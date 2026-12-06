"""Conversa gerada pelo LLM no motor: resposta de fora no lugar da fala do autor, e conversa sem tópico."""

import pytest

from devaneio.engine import (
    EngineError,
    RuleBudget,
    add_character,
    apply_rules,
    change_disposition,
    conversation,
    initial_state,
    talk,
    talk_free,
)
from devaneio.rules import RuleSystem
from devaneio.schema import Campaign

TOPICS = [
    {"id": "oficio", "label": "O ofício", "text": "Forjo o que a vila precisa."},
    {"id": "so-ia", "label": "Só o mestre sabe", "text": ""},
    {
        "id": "teste",
        "label": "Pedir desconto",
        "text": "Vá lá.",
        "text_fail": "Nem pensar.",
        "check": {"skill": "persuadir", "difficulty": "normal"},
    },
]


@pytest.fixture
def world(campaign_data, rules_data):
    def build(mode="both", *campaign_rules):
        npc = next(n for n in campaign_data["npcs"] if n["id"] == "ferreiro")
        topics = [t for t in TOPICS if t["text"] or mode == "free"]
        npc["talk"] = {"mode": mode, "voice": "Seco.", "topics": topics}
        campaign_data["rules"] = list(campaign_rules)
        campaign = Campaign.model_validate(campaign_data)
        rules = RuleSystem.model_validate(rules_data)
        state = initial_state(campaign, rules, 4)
        state = add_character(state, campaign, rules, character_id="aria", name="Aria").state
        return campaign, rules, state

    return build


def test_a_generated_reply_replaces_the_authored_line_and_logs_what_was_said(world):
    campaign, rules, state = world()
    result = talk(
        state,
        campaign,
        rules,
        character_id="aria",
        npc_id="ferreiro",
        topic_id="oficio",
        said="Bram, o que você faz aqui?",
        reply="Forjo, moça. O que mais?",
    )
    event = result.state.events[-1]
    assert event.data["reply"] == "Forjo, moça. O que mais?"
    assert event.data["said"] == "Bram, o que você faz aqui?"
    assert event.data["topic_id"] == "oficio"
    assert "Forjo, moça." in event.text
    assert "O ofício" in event.text
    assert len(state.events) == 1  # só o ingresso de Aria: a entrada ficou intacta


def test_a_topic_with_a_check_keeps_the_authored_lines_even_if_a_reply_comes(world):
    campaign, rules, state = world()
    result = talk(
        state,
        campaign,
        rules,
        character_id="aria",
        npc_id="ferreiro",
        topic_id="teste",
        reply="inventado",
    )
    assert result.state.events[-1].data["reply"] in ("Vá lá.", "Nem pensar.")


def test_a_topic_without_authored_text_is_talked_only_with_a_reply(world):
    campaign, rules, state = world("free")
    with pytest.raises(EngineError, match="mestre de IA"):
        talk(state, campaign, rules, character_id="aria", npc_id="ferreiro", topic_id="so-ia")
    done = talk(
        state,
        campaign,
        rules,
        character_id="aria",
        npc_id="ferreiro",
        topic_id="so-ia",
        reply="Segredo de ofício.",
    )
    assert done.state.events[-1].data["reply"] == "Segredo de ofício."


def test_a_free_talk_logs_an_event_without_a_topic(world):
    campaign, rules, state = world()
    result = talk_free(
        state,
        campaign,
        rules,
        character_id="aria",
        npc_id="ferreiro",
        said="Bom dia, Bram.",
        reply="Dia.",
    )
    event = result.state.events[-1]
    assert (event.kind, event.data["topic_id"], event.data["free"]) == ("talk", "", True)
    assert event.text == "Aria conversou com Bram: «Bom dia, Bram.» Bram diz: «Dia.»"
    [exchange] = conversation(result.state, "ferreiro")
    assert (exchange.said, exchange.reply, exchange.topic_id) == ("Bom dia, Bram.", "Dia.", "")


def test_a_free_talk_never_closes_a_topic_or_fires_rules(world):
    rule = {
        "id": "gostou",
        "name": "Gostou",
        "on": {"event": "talk", "npc_id": "ferreiro"},
        "do": [{"effect": "change_disposition", "target": "npc", "npc_id": "ferreiro", "by": "2"}],
    }
    campaign, rules, state = world("both", rule)
    free = talk_free(
        state, campaign, rules, character_id="aria", npc_id="ferreiro", said="Oi", reply="Oi."
    )
    ran = apply_rules(free.state, campaign, rules, since=0, budget=RuleBudget()).state
    assert ran.npcs["ferreiro"].disposition == state.npcs["ferreiro"].disposition
    topic = talk(
        free.state, campaign, rules, character_id="aria", npc_id="ferreiro", topic_id="oficio"
    )
    ran = apply_rules(topic.state, campaign, rules, since=0, budget=RuleBudget()).state
    assert ran.npcs["ferreiro"].disposition == state.npcs["ferreiro"].disposition + 2


def test_a_free_talk_needs_a_mode_that_allows_it(world):
    campaign, rules, state = world("lines")
    with pytest.raises(EngineError, match="só conversa por tópicos"):
        talk_free(
            state, campaign, rules, character_id="aria", npc_id="ferreiro", said="Oi", reply="Oi."
        )


def test_a_hostile_npc_does_not_chat_freely(world):
    campaign, rules, state = world()
    hostile = change_disposition(state, campaign, npc_id="ferreiro", by=-9).state
    with pytest.raises(EngineError, match="hostil"):
        talk_free(
            hostile, campaign, rules, character_id="aria", npc_id="ferreiro", said="Oi", reply="Oi."
        )


def test_a_free_talk_refuses_an_absent_or_unknown_npc(world):
    campaign, rules, state = world()
    for npc_id, message in (("sacerdote", "não está aqui"), ("fantasma", "não está no estado")):
        with pytest.raises(EngineError, match=message):
            talk_free(
                state, campaign, rules, character_id="aria", npc_id=npc_id, said="Oi", reply="Oi."
            )
