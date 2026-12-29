"""A ação ``talk`` do motor: conversa com um NPC por um tópico do autor, com teste opcional."""

import pytest
from pydantic import TypeAdapter

from devaneio.engine import (
    EngineError,
    RuleBudget,
    add_character,
    apply_damage,
    apply_rules,
    change_disposition,
    end_turn,
    initial_state,
    open_topics,
    talk,
)
from devaneio.rules import RuleSystem
from devaneio.schema import Campaign, Condition, GameState

SEED = 11
PERSUADE = {"skill": "persuadir", "difficulty": "normal"}
TOPICS = [
    {"id": "oficio", "label": "O ofício", "text": "Forjo o que a vila precisa."},
    {"id": "trato", "label": "Um trato", "text": "Fechado.", "parley": True},
    {"id": "fiado", "label": "Pedir fiado", "text": "Só desta vez.", "once": False},
    {
        "id": "desconto",
        "label": "Pedir desconto",
        "text": "Está bem, vá lá.",
        "text_fail": "Nem pensar.",
        "check": PERSUADE,
    },
    {
        "id": "ruinas",
        "label": "Perguntar das ruínas",
        "text": "Não subo lá.",
        "when": [{"kind": "at_location", "location_id": "ruinas"}],
    },
    {"id": "so-ia", "label": "Só o mestre sabe", "text": ""},
]


@pytest.fixture
def world(campaign_data, rules_data):
    """Uma função que monta (campanha, sistema, estado com Aria) com o Bram conversando por ``TOPICS``."""

    def build(*campaign_rules, mode="lines"):
        npc = next(n for n in campaign_data["npcs"] if n["id"] == "ferreiro")
        topics = TOPICS if mode == "free" else [t for t in TOPICS if t["text"]]
        npc["talk"] = {"mode": mode, "topics": topics}
        campaign_data["rules"] = list(campaign_rules)
        campaign = Campaign.model_validate(campaign_data)
        rules = RuleSystem.model_validate(rules_data)
        state = initial_state(campaign, rules, SEED)
        state = add_character(state, campaign, rules, character_id="aria", name="Aria").state
        return campaign, rules, state

    return build


def speak(world_, topic="oficio", **kwargs):
    campaign, rules, state = world_
    return talk(
        state, campaign, rules, character_id="aria", npc_id="ferreiro", topic_id=topic, **kwargs
    )


# --- o evento ----------------------------------------------------------------------------


def test_a_talk_is_pure_and_logs_what_was_said_and_answered(world):
    campaign, rules, state = world()
    before = state.model_dump()
    result = talk(state, campaign, rules, character_id="aria", npc_id="ferreiro", topic_id="oficio")
    assert state.model_dump() == before
    assert result.text == (
        "Aria falou com Bram sobre o assunto O ofício. Bram diz: «Forjo o que a vila precisa.»"
    )
    event = result.state.events[-1]
    assert (event.kind, event.turn, event.text) == ("talk", state.turn, result.text)
    assert event.data == {
        "actor_kind": "character",
        "actor_id": "aria",
        "npc_id": "ferreiro",
        "target_kind": "npc",
        "target_id": "ferreiro",
        "npc_locations": {"ferreiro": "vila"},
        "topic_id": "oficio",
        "said": "O ofício",
        "reply": "Forjo o que a vila precisa.",
        "scene": "",
        "passed": True,
    }
    assert result.state.rng_draws == state.rng_draws  # sem teste, nada de dado
    assert len(result.state.events) == len(state.events) + 1


def test_a_topic_with_a_check_rolls_it_and_answers_by_the_result(world):
    campaign, rules, state = world()
    outcomes = {}
    for seed in range(40):
        seeded = state.model_copy(update={"rng_seed": seed})
        result = talk(
            seeded, campaign, rules, character_id="aria", npc_id="ferreiro", topic_id="desconto"
        )
        passed = result.passed
        outcomes.setdefault(passed, result)
    assert set(outcomes) == {True, False}  # em 40 sementes aparecem os dois desfechos
    won, lost = outcomes[True], outcomes[False]
    for result in (won, lost):
        kinds = [e.kind for e in result.state.events[len(state.events) :]]
        assert kinds == ["check", "talk"]
        assert result.state.rng_draws > state.rng_draws
        assert result.state.events[-1].data["outcome"] == result.check.outcome.value
        assert result.check.skill_id == "persuadir"
    assert won.state.events[-1].data["reply"] == "Está bem, vá lá."
    # A falha é narração do autor, não fala do NPC: nada de "Bram diz: «»".
    assert lost.state.events[-1].data["reply"] == ""
    assert lost.state.events[-1].data["scene"] == "Nem pensar."
    assert lost.text.endswith("sobre o assunto Pedir desconto. Nem pensar.")
    assert "diz" not in lost.text
    assert "«" not in lost.text


def test_a_failed_check_without_a_failure_line_gets_a_plain_answer(campaign_data, rules_data):
    npc = next(n for n in campaign_data["npcs"] if n["id"] == "ferreiro")
    npc["talk"] = {"topics": [{**TOPICS[3], "text_fail": ""}]}
    campaign, rules = Campaign.model_validate(campaign_data), RuleSystem.model_validate(rules_data)
    base = add_character(
        initial_state(campaign, rules, SEED), campaign, rules, character_id="aria", name="Aria"
    ).state
    lost = next(
        r
        for s in range(40)
        if not (
            r := talk(
                base.model_copy(update={"rng_seed": s}),
                campaign,
                rules,
                character_id="aria",
                npc_id="ferreiro",
                topic_id="desconto",
            )
        ).passed
    )
    assert lost.state.events[-1].data["reply"] == ""
    assert lost.state.events[-1].data["scene"] == ""
    assert lost.text.endswith("Bram não se deixa convencer.")


# --- recusas -----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("kwargs", "message"),
    [
        ({"character_id": "ninguem"}, r"personagem 'ninguem' não está no estado"),
        ({"npc_id": "fantasma"}, r"npc 'fantasma' não está no estado"),
        ({"npc_id": "sacerdote"}, r"npc 'sacerdote' não está aqui"),
        ({"topic_id": "nada"}, r"npc 'ferreiro' não conversa sobre 'nada' agora"),
        ({"topic_id": "ruinas"}, r"npc 'ferreiro' não conversa sobre 'ruinas' agora"),
    ],
)
def test_refusals(world, kwargs, message):
    campaign, rules, state = world(mode="lines")
    npc = next(n for n in campaign.npcs if n.id == "ferreiro")
    assert npc.talk is not None
    args = {"character_id": "aria", "npc_id": "ferreiro", "topic_id": "oficio", **kwargs}
    with pytest.raises(EngineError, match=message):
        talk(state, campaign, rules, **args)


def test_an_npc_without_talk_does_not_talk(world):
    campaign, rules, state = world()
    with pytest.raises(EngineError, match=r"npc 'sacerdote' não conversa"):
        talk(
            state.model_copy(update={"current_location_id": "ruinas"}),
            campaign,
            rules,
            character_id="aria",
            npc_id="sacerdote",
            topic_id="x",
        )


def test_a_dead_npc_does_not_talk(world):
    campaign, rules, state = world()
    dead = apply_damage(
        state, campaign, target_kind="npc", target_id="ferreiro", amount=99, source="x"
    ).state
    with pytest.raises(EngineError, match=r"npc 'ferreiro' está morto"):
        talk(dead, campaign, rules, character_id="aria", npc_id="ferreiro", topic_id="oficio")


def test_a_topic_without_authored_text_needs_the_ai_master(world):
    campaign, rules, state = world(mode="free")
    with pytest.raises(EngineError, match=r"tópico 'so-ia' não tem fala escrita"):
        talk(state, campaign, rules, character_id="aria", npc_id="ferreiro", topic_id="so-ia")


# --- o que o NPC aceita ------------------------------------------------------------------


def test_a_hostile_npc_only_talks_on_parley_topics(world):
    campaign, rules, state = world()
    hostile = change_disposition(state, campaign, npc_id="ferreiro", by=-5).state
    assert hostile.npcs["ferreiro"].disposition < rules.dispositions.hostile_below
    with pytest.raises(
        EngineError, match=r"npc 'ferreiro' está hostil e não conversa sobre 'oficio'"
    ):
        talk(hostile, campaign, rules, character_id="aria", npc_id="ferreiro", topic_id="oficio")
    result = talk(
        hostile, campaign, rules, character_id="aria", npc_id="ferreiro", topic_id="trato"
    )
    assert result.state.events[-1].data["topic_id"] == "trato"


def test_once_closes_a_topic_for_the_whole_group_after_it_was_talked(world):
    campaign, rules, state = world()
    first = speak((campaign, rules, state)).state
    with pytest.raises(EngineError, match=r"tópico 'oficio' já foi conversado"):
        talk(first, campaign, rules, character_id="aria", npc_id="ferreiro", topic_id="oficio")
    again = talk(first, campaign, rules, character_id="aria", npc_id="ferreiro", topic_id="fiado")
    twice = talk(
        again.state, campaign, rules, character_id="aria", npc_id="ferreiro", topic_id="fiado"
    )
    assert twice.state.events[-1].data["topic_id"] == "fiado"  # once = false repete


def lost_talk(world_, topic="desconto"):
    """Uma conversa de ``topic`` em que o teste falhou (procura a semente que falha)."""
    campaign, rules, state = world_
    return next(
        r
        for s in range(40)
        if not (
            r := speak((campaign, rules, state.model_copy(update={"rng_seed": s})), topic)
        ).passed
    )


def test_a_failed_check_does_not_use_up_a_once_topic_but_a_pass_does(world):
    campaign, rules, state = world()
    lost = lost_talk((campaign, rules, state))
    next_turn = end_turn(lost.state)
    retry = talk(
        next_turn, campaign, rules, character_id="aria", npc_id="ferreiro", topic_id="desconto"
    )
    assert retry.state.events[-1].kind == "talk"  # falhar não gasta o tópico: tenta de novo depois
    won = next(
        r
        for s in range(40)
        if (
            r := speak((campaign, rules, state.model_copy(update={"rng_seed": s})), "desconto")
        ).passed
    )
    with pytest.raises(EngineError, match=r"tópico 'desconto' já foi conversado"):
        talk(
            won.state, campaign, rules, character_id="aria", npc_id="ferreiro", topic_id="desconto"
        )


def test_a_failed_check_closes_the_topic_for_the_rest_of_the_turn(world):
    campaign, rules, state = world()
    lost = lost_talk((campaign, rules, state))
    with pytest.raises(EngineError, match=r"tópico 'desconto' falhou neste turno"):
        talk(
            lost.state, campaign, rules, character_id="aria", npc_id="ferreiro", topic_id="desconto"
        )
    assert "desconto" not in [t.id for t in open_topics(lost.state, campaign, rules, "ferreiro")]


def test_the_closed_topic_is_closed_for_the_whole_group_and_opens_next_turn(world):
    campaign, rules, state = world()
    state = add_character(state, campaign, rules, character_id="zed", name="Zed").state
    lost = lost_talk((campaign, rules, state))
    with pytest.raises(EngineError, match=r"falhou neste turno"):
        talk(
            lost.state, campaign, rules, character_id="zed", npc_id="ferreiro", topic_id="desconto"
        )
    reopened = end_turn(lost.state)
    assert "desconto" in [t.id for t in open_topics(reopened, campaign, rules, "ferreiro")]


def test_a_failed_topic_does_not_close_the_other_topics_of_the_npc(world):
    campaign, rules, state = world()
    lost = lost_talk((campaign, rules, state))
    other = talk(
        lost.state, campaign, rules, character_id="aria", npc_id="ferreiro", topic_id="oficio"
    )
    assert other.state.events[-1].data["topic_id"] == "oficio"


def test_open_topics_lists_what_can_be_talked_now(world):
    campaign, rules, state = world()
    ids = [t.id for t in open_topics(state, campaign, rules, "ferreiro")]
    assert ids == ["oficio", "trato", "fiado", "desconto"]  # "ruinas" espera o local
    after = speak((campaign, rules, state)).state
    assert [t.id for t in open_topics(after, campaign, rules, "ferreiro")] == [
        "trato",
        "fiado",
        "desconto",
    ]
    hostile = change_disposition(state, campaign, npc_id="ferreiro", by=-5).state
    assert [t.id for t in open_topics(hostile, campaign, rules, "ferreiro")] == ["trato"]
    assert open_topics(state, campaign, rules, "sacerdote") == []  # não conversa (e não está aqui)


@pytest.mark.parametrize(
    ("when", "open_it"),
    [
        (
            {"kind": "carries_item", "who": "any_character", "item": "mapa"},
            lambda state: state.characters["aria"].inventory.append("mapa"),
        ),
        (
            {"kind": "npc_hostile", "npc_id": "sacerdote"},
            lambda state: setattr(state.npcs["sacerdote"], "disposition", -9),
        ),
    ],
)
def test_a_topic_opens_when_its_condition_starts_to_hold(world, campaign_data, when, open_it):
    next(n for n in campaign_data["npcs"] if n["id"] == "sacerdote")["disposition"] = 0
    campaign, rules, state = world()
    waits = next(t for t in campaign.npcs[0].talk.topics if t.id == "ruinas")
    waits.when = TypeAdapter(list[Condition]).validate_python([when])
    with pytest.raises(EngineError, match="ruinas"):
        speak((campaign, rules, state), "ruinas")
    open_it(state)
    assert speak((campaign, rules, state), "ruinas").state.events[-1].data["topic_id"] == "ruinas"


# --- as regras do autor ------------------------------------------------------------------


def disposition_rule(on):
    return {
        "id": "gostou",
        "name": "Gostou",
        "on": on,
        "do": [{"effect": "change_disposition", "target": "npc", "npc_id": "ferreiro", "by": "2"}],
    }


def after_rules(campaign, rules, state, since):
    return apply_rules(state, campaign, rules, since=since, budget=RuleBudget()).state


def test_a_talk_rule_fires_on_the_matching_npc_and_topic(world):
    on = {"event": "talk", "npc_id": "ferreiro", "topic_id": "oficio"}
    campaign, rules, state = world(disposition_rule(on))
    result = speak((campaign, rules, state), "oficio")
    after = after_rules(campaign, rules, result.state, len(state.events))
    assert after.npcs["ferreiro"].disposition == state.npcs["ferreiro"].disposition + 2
    other = speak((campaign, rules, state), "fiado")
    unchanged = after_rules(campaign, rules, other.state, len(state.events))
    assert unchanged.npcs["ferreiro"].disposition == state.npcs["ferreiro"].disposition


def test_a_talk_rule_knows_who_spoke_and_filters_by_passed(world):
    reward = {
        "id": "premio",
        "name": "Prêmio",
        "on": {"event": "talk", "npc_id": "ferreiro", "topic_id": "desconto", "passed": True},
        "do": [{"effect": "give_item", "target": "actor", "item": "Desconto"}],
    }
    campaign, rules, state = world(reward)
    won = next(
        r
        for s in range(40)
        if (
            r := speak((campaign, rules, state.model_copy(update={"rng_seed": s})), "desconto")
        ).passed
    )
    lost = next(
        r
        for s in range(40)
        if not (
            r := speak((campaign, rules, state.model_copy(update={"rng_seed": s})), "desconto")
        ).passed
    )
    assert (
        "Desconto"
        in after_rules(campaign, rules, won.state, len(state.events)).characters["aria"].inventory
    )
    assert (
        "Desconto"
        not in after_rules(campaign, rules, lost.state, len(state.events))
        .characters["aria"]
        .inventory
    )


def test_talk_events_are_exported_as_a_state_the_schema_accepts(world):
    campaign, rules, state = world()
    result = speak((campaign, rules, state))
    assert GameState.model_validate_json(result.state.model_dump_json()) == result.state


@pytest.mark.parametrize(("passed", "fires"), [(True, True), (False, False)])
def test_a_topic_without_a_check_counts_as_passed_for_the_rules(world, passed, fires):
    on = {"event": "talk", "npc_id": "ferreiro", "topic_id": "oficio", "passed": passed}
    campaign, rules, state = world(disposition_rule(on))
    result = speak((campaign, rules, state), "oficio")
    after = after_rules(campaign, rules, result.state, len(state.events))
    raised = after.npcs["ferreiro"].disposition > state.npcs["ferreiro"].disposition
    assert raised is fires
