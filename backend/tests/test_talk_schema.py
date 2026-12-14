"""Os dados do diálogo com NPC: ``Npc.talk``, o gatilho ``talk`` e a integridade deles na carga."""

import pytest
from pydantic import TypeAdapter, ValidationError

from devaneio.rules import RuleSystem, validate_campaign_against_rules, validate_rules
from devaneio.schema import (
    EVENTS_WITH_ACTOR,
    Campaign,
    OnTalk,
    Trigger,
    validate_campaign,
)

SMITH = "ferreiro"


def topic(**fields) -> dict:
    return {
        "id": "oficio",
        "label": "Perguntar do ofício",
        "text": "Forjo o que a vila precisa.",
        **fields,
    }


def with_talk(campaign_data: dict, npc_id: str = SMITH, **talk) -> dict:
    """A campanha com ``talk`` no NPC; ``mode`` e ``topics`` têm padrão de modo ``lines`` com um tópico."""
    npc = next(n for n in campaign_data["npcs"] if n["id"] == npc_id)
    npc["talk"] = {"mode": "lines", "topics": [topic()], **talk}
    return campaign_data


def campaign_errors(campaign_data: dict) -> list[str]:
    return validate_campaign(Campaign.model_validate(campaign_data))


# --- o NPC e os tópicos ------------------------------------------------------------------


def test_an_npc_without_talk_is_still_valid(campaign):
    assert all(npc.talk is None for npc in campaign.npcs)
    assert validate_campaign(campaign) == []


def test_a_topic_has_safe_defaults(campaign_data):
    talk = Campaign.model_validate(with_talk(campaign_data)).npcs[0].talk
    assert talk is not None
    first = talk.topics[0]
    assert (
        first.once,
        first.parley,
        first.costs_action,
        first.when,
        first.check,
        first.text_fail,
    ) == (
        True,
        False,
        False,
        [],
        None,
        "",
    )


@pytest.mark.parametrize("mode", ["lines", "both"])
def test_modes_with_authored_text_need_text_in_every_topic(campaign_data, mode):
    broken = with_talk(campaign_data, mode=mode, topics=[topic(text="")])
    with pytest.raises(ValidationError, match="precisa da fala do NPC"):
        Campaign.model_validate(broken)


@pytest.mark.parametrize("mode", ["lines", "both"])
def test_modes_with_authored_text_need_at_least_one_topic(campaign_data, mode):
    with pytest.raises(ValidationError, match="ao menos um assunto"):
        Campaign.model_validate(with_talk(campaign_data, mode=mode, topics=[]))


def test_free_mode_allows_no_topics_and_topics_without_text(campaign_data):
    free = with_talk(campaign_data, mode="free", voice="Fala pouco e seco.", topics=[])
    assert campaign_errors(free) == []
    free["npcs"][0]["talk"]["topics"] = [topic(text="")]
    assert campaign_errors(free) == []


def test_a_failure_line_needs_a_check(campaign_data):
    broken = with_talk(campaign_data, topics=[topic(text_fail="Ele vira as costas.")])
    with pytest.raises(ValidationError, match="text_fail"):
        Campaign.model_validate(broken)


def test_a_topic_may_carry_a_check_and_a_failure_line(campaign_data):
    check = {"skill": "persuadir", "difficulty": "normal"}
    ok = with_talk(campaign_data, topics=[topic(check=check, text_fail="Ele vira as costas.")])
    assert campaign_errors(ok) == []


def test_limits_on_label_and_number_of_topics(campaign_data):
    with pytest.raises(ValidationError):
        Campaign.model_validate(with_talk(campaign_data, topics=[topic(label="x" * 61)]))
    many = [topic(id=f"t{i}") for i in range(21)]
    with pytest.raises(ValidationError):
        Campaign.model_validate(with_talk(campaign_data, topics=many))


def test_unknown_fields_are_refused(campaign_data):
    with pytest.raises(ValidationError):
        Campaign.model_validate(with_talk(campaign_data, humor="bom"))


# --- integridade na carga ----------------------------------------------------------------


def test_duplicate_topic_ids_in_one_npc_are_reported(campaign_data):
    twin = with_talk(campaign_data, topics=[topic(), topic(label="Outra")])
    assert campaign_errors(twin) == ["npc 'ferreiro', tópicos: id duplicado 'oficio' (2 vezes)"]


def test_the_same_topic_id_in_two_npcs_is_fine(campaign_data):
    with_talk(campaign_data, SMITH)
    with_talk(campaign_data, "sacerdote")
    assert campaign_errors(campaign_data) == []


def test_topic_conditions_must_cite_what_exists(campaign_data):
    when = [
        {"kind": "at_location", "location_id": "nada"},
        {"kind": "beat_done", "beat_id": "fantasma"},
    ]
    broken = with_talk(campaign_data, topics=[topic(when=when)])
    assert campaign_errors(broken) == [
        "npc 'ferreiro', tópico 'oficio', when: local 'nada' não existe",
        "npc 'ferreiro', tópico 'oficio', when: marco 'fantasma' não existe",
    ]


def test_topic_conditions_walk_inside_any_all_and_not(campaign_data):
    when = [{"kind": "not", "condition": {"kind": "npc_down", "npc_id": "ninguem"}}]
    broken = with_talk(campaign_data, topics=[topic(when=when)])
    assert campaign_errors(broken) == [
        "npc 'ferreiro', tópico 'oficio', when: npc 'ninguem' não existe"
    ]


# --- contra o sistema de regras ----------------------------------------------------------


def against_rules(campaign_data: dict, rules_data: dict) -> list[str]:
    return validate_campaign_against_rules(
        Campaign.model_validate(campaign_data), RuleSystem.model_validate(rules_data)
    )


def test_a_topic_check_must_use_a_skill_and_a_difficulty_of_the_system(campaign_data, rules_data):
    check = {"skill": "magia", "difficulty": "impossivel"}
    broken = with_talk(campaign_data, topics=[topic(check=check)])
    assert against_rules(broken, rules_data) == [
        "npc 'ferreiro', tópico 'oficio': habilidade 'magia' não existe no sistema",
        "npc 'ferreiro', tópico 'oficio': dificuldade 'impossivel' não existe no sistema",
    ]


def test_a_valid_topic_check_passes_against_the_system(campaign_data, rules_data):
    check = {"skill": "persuadir", "difficulty": "dificil"}
    ok = with_talk(campaign_data, topics=[topic(check=check)])
    assert against_rules(ok, rules_data) == []


def test_a_topic_cannot_depend_on_a_resource_not_everyone_sees(campaign_data, rules_data):
    rules_data["resources"] = [{"id": "SEGREDO", "name": "Segredo", "max": 3, "visible_to": "host"}]
    when = [
        {"kind": "resource_at_least", "who": "any_character", "resource": "SEGREDO", "value": 1}
    ]
    broken = with_talk(campaign_data, topics=[topic(when=when)])
    assert against_rules(broken, rules_data) == [
        "npc 'ferreiro', tópico 'oficio', when: recurso 'SEGREDO' nem todos veem; o marco ou o fato o revelaria"
    ]


# --- o gatilho ``talk`` ------------------------------------------------------------------


def trigger(**fields) -> OnTalk:
    adapter: TypeAdapter[Trigger] = TypeAdapter(Trigger)
    parsed = adapter.validate_python({"event": "talk", **fields})
    assert isinstance(parsed, OnTalk)
    return parsed


def test_the_talk_trigger_accepts_its_filters():
    assert trigger().npc_id is None
    full = trigger(npc_id="ferreiro", topic_id="oficio", passed=True)
    assert (full.npc_id, full.topic_id, full.passed) == ("ferreiro", "oficio", True)


def test_talk_events_have_an_actor():
    assert "talk" in EVENTS_WITH_ACTOR


def rule(**fields) -> dict:
    base = {
        "id": "r",
        "name": "R",
        "on": {"event": "talk", "npc_id": "ferreiro", "topic_id": "oficio"},
        "do": [{"effect": "change_disposition", "target": "npc", "npc_id": "ferreiro", "by": "1"}],
    }
    return base | fields


def rule_errors(campaign_data: dict, rules_data: dict, *rules: dict) -> list[str]:
    campaign_data["rules"] = list(rules)
    return against_rules(campaign_data, rules_data)


def test_a_talk_rule_on_a_real_topic_is_valid(campaign_data, rules_data):
    with_talk(campaign_data)
    assert rule_errors(campaign_data, rules_data, rule()) == []


def test_a_talk_rule_may_use_the_actor(campaign_data, rules_data):
    with_talk(campaign_data)
    gives = rule(do=[{"effect": "give_item", "target": "actor", "item": "Faca"}])
    assert rule_errors(campaign_data, rules_data, gives) == []


def test_a_talk_rule_must_cite_an_npc_and_a_topic_that_exist(campaign_data, rules_data):
    with_talk(campaign_data)
    ghost = rule(on={"event": "talk", "npc_id": "fantasma"})
    other = rule(id="s", on={"event": "talk", "npc_id": "ferreiro", "topic_id": "nada"})
    assert rule_errors(campaign_data, rules_data, ghost, other) == [
        "regra 'r' (campanha): npc 'fantasma' não existe",
        "regra 's' (campanha): o assunto 'nada' não existe em Bram",
    ]


def test_a_topic_filter_without_an_npc_is_refused(campaign_data, rules_data):
    with_talk(campaign_data)
    loose = rule(on={"event": "talk", "topic_id": "oficio"})
    assert rule_errors(campaign_data, rules_data, loose) == [
        "regra 'r' (campanha): para filtrar por assunto, escolha antes o NPC"
    ]


def test_passed_only_makes_sense_for_a_topic_with_a_check(campaign_data, rules_data):
    with_talk(campaign_data)
    plain = rule(on={"event": "talk", "npc_id": "ferreiro", "topic_id": "oficio", "passed": True})
    no_topic = rule(id="s", on={"event": "talk", "npc_id": "ferreiro", "passed": True})
    assert rule_errors(campaign_data, rules_data, plain, no_topic) == [
        "regra 'r' (campanha): o assunto “Perguntar do ofício” de Bram não tem teste; "
        "o resultado (passou ou falhou) não vale",
        "regra 's' (campanha): o resultado do teste (passou ou falhou) só vale com um assunto "
        "escolhido, e que tenha teste",
    ]


def test_passed_is_fine_on_a_topic_with_a_check(campaign_data, rules_data):
    check = {"skill": "persuadir", "difficulty": "normal"}
    with_talk(campaign_data, topics=[topic(check=check)])
    ok = rule(on={"event": "talk", "npc_id": "ferreiro", "topic_id": "oficio", "passed": False})
    assert rule_errors(campaign_data, rules_data, ok) == []


def test_a_system_rule_may_listen_to_any_talk_but_not_name_an_npc(rules_data):
    rules_data["rules"] = [
        rule(on={"event": "talk"}, do=[{"effect": "heal", "target": "actor", "amount": "1"}])
    ]
    assert validate_rules(RuleSystem.model_validate(rules_data)) == []
    rules_data["rules"] = [rule()]
    assert validate_rules(RuleSystem.model_validate(rules_data)) == [
        "regra 'r' (sistema): regra do sistema não pode citar o npc 'ferreiro', que é da campanha"
    ]


def test_the_author_may_make_a_topic_cost_the_action_of_the_turn(campaign_data):
    costly = with_talk(campaign_data, topics=[topic(costs_action=True)])
    assert Campaign.model_validate(costly).npcs[0].talk.topics[0].costs_action is True
