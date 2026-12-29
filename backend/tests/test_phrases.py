"""As regras e condições em português (``rules/phrases.py``)."""

from typing import get_args

import pytest
from pydantic import TypeAdapter

from devaneio.rules import Phrases, RuleSystem
from devaneio.schema import Action, Campaign, Condition, Effect, Rule, RuleCondition, Trigger

STRESS = {"id": "STRESS", "name": "Estresse", "max": 10}


@pytest.fixture
def phrases(campaign_data, rules_data) -> Phrases:
    rules_data["resources"] = [STRESS]
    return Phrases(Campaign.model_validate(campaign_data), RuleSystem.model_validate(rules_data))


def kinds_of(union, field):
    """Os valores do discriminador de cada variante de uma união do contrato."""
    variants = get_args(get_args(union)[0])
    return {value for v in variants for value in get_args(v.model_fields[field].annotation)}


TRIGGERS = [
    ({"event": "move"}, "Quando o grupo mudar de local"),
    ({"event": "move", "to_location_id": "ruinas"}, "Quando o grupo for para Ruínas do Templo"),
    ({"event": "move", "from_location_id": "vila"}, "Quando o grupo sair de Vila de Pedra Alta"),
    (
        {"event": "move", "from_location_id": "vila", "to_location_id": "floresta"},
        "Quando o grupo sair de Vila de Pedra Alta para Floresta Cinzenta",
    ),
    ({"event": "check"}, "Quando alguém fizer um teste"),
    (
        {"event": "check", "skill_id": "lutar", "passed": True},
        "Quando alguém fizer um teste de Lutar e passar",
    ),
    ({"event": "check", "passed": False}, "Quando alguém fizer um teste e falhar"),
    ({"event": "damage"}, "Quando alguém sofrer dano"),
    ({"event": "heal"}, "Quando alguém for curado"),
    ({"event": "resource_changed"}, "Quando um recurso de alguém mudar"),
    (
        {"event": "resource_changed", "resource": "STRESS", "direction": "up"},
        "Quando alguém ganhar Estresse",
    ),
    ({"event": "resource_changed", "direction": "down"}, "Quando um recurso de alguém descer"),
    ({"event": "turn_end"}, "Ao fim de cada turno"),
    (
        {"event": "beat_activated", "beat_id": "chegada"},
        "Quando o marco «Chegada à vila» for ativado",
    ),
    ({"event": "beat_done"}, "Quando um marco for concluído"),
    (
        {"event": "beat_failed", "beat_id": "chegada"},
        "Quando o marco «Chegada à vila» falhar",
    ),
    ({"event": "reveal"}, "Quando um fato for revelado"),
    ({"event": "item_gained", "item": "punhos"}, "Quando alguém ganhar Punhos"),
    ({"event": "item_lost"}, "Quando alguém perder um item"),
    ({"event": "talk"}, "Quando alguém falar com um NPC"),
    ({"event": "talk", "npc_id": "ferreiro"}, "Quando alguém falar com Bram"),
    (
        {"event": "talk", "npc_id": "ferreiro", "topic_id": "nada", "passed": True},
        "Quando alguém falar com Bram sobre «nada» e passar no teste",
    ),
]


@pytest.mark.parametrize(("data", "phrase"), TRIGGERS)
def test_triggers(phrases, data, phrase):
    assert phrases.trigger(TypeAdapter(Trigger).validate_python(data)) == phrase


def test_every_trigger_kind_has_a_phrase():
    assert {d["event"] for d, _ in TRIGGERS} == kinds_of(Trigger, "event")


CONDITIONS = [
    ({"kind": "at_location", "location_id": "vila"}, "o grupo estiver em Vila de Pedra Alta"),
    ({"kind": "npc_down", "npc_id": "sacerdote"}, "Irmão Vael tiver caído"),
    (
        {"kind": "beat_done", "beat_id": "chegada"},
        "o marco «Chegada à vila» estiver concluído",
    ),
    ({"kind": "turn_at_least", "turn": 3}, "o turno for 3 ou mais"),
    (
        {"kind": "check_passed", "skill_id": "lutar"},
        "algum personagem tiver passado num teste de Lutar",
    ),
    (
        {"kind": "check_passed", "skill_id": "lutar", "location_id": "ruinas"},
        "algum personagem tiver passado num teste de Lutar em Ruínas do Templo",
    ),
    (
        {"kind": "resource_at_least", "who": "any_character", "resource": "STRESS", "value": 5},
        "algum personagem tiver Estresse de pelo menos 5",
    ),
    (
        {"kind": "resource_at_most", "who": "every_character", "resource": "STRESS", "value": 2},
        "todos os personagens tiverem Estresse de no máximo 2",
    ),
    (
        {
            "kind": "resource_at_least",
            "who": "npc",
            "npc_id": "ferreiro",
            "resource": "STRESS",
            "value": 1,
        },
        "Bram tiver Estresse de pelo menos 1",
    ),
    ({"kind": "npc_hostile", "npc_id": "ferreiro"}, "Bram estiver hostil"),
    (
        {"kind": "beat_active", "beat_id": "chegada"},
        "o marco «Chegada à vila» estiver em andamento",
    ),
    ({"kind": "beat_failed", "beat_id": "chegada"}, "o marco «Chegada à vila» tiver falhado"),
    (
        {"kind": "fact_revealed", "fact_id": "sacerdote-segredo"},
        "o fato «Irmão Vael é o líder do culto.» já tiver sido revelado",
    ),
    (
        {"kind": "carries_item", "who": "any_character", "item": "Corda"},
        "algum personagem carregar Corda",
    ),
    (
        {"kind": "carries_item", "who": "every_character", "item": "adaga"},
        "todos os personagens carregarem Adaga",
    ),
    (
        {"kind": "attribute_at_least", "who": "any_character", "attribute": "FOR", "value": 3},
        "algum personagem tiver Força de pelo menos 3",
    ),
    (
        {"kind": "attribute_at_most", "who": "every_character", "attribute": "FOR", "value": 2},
        "todos os personagens tiverem Força de no máximo 2",
    ),
    (
        {
            "kind": "any",
            "of": [
                {"kind": "turn_at_least", "turn": 2},
                {"kind": "npc_down", "npc_id": "ferreiro"},
            ],
        },
        "ao menos uma destas valer: o turno for 2 ou mais; Bram tiver caído",
    ),
    (
        {"kind": "all", "of": [{"kind": "turn_at_least", "turn": 2}]},
        "todas estas valerem: o turno for 2 ou mais",
    ),
    (
        {"kind": "not", "condition": {"kind": "at_location", "location_id": "vila"}},
        "o grupo não estiver em Vila de Pedra Alta",
    ),
    (
        {"kind": "not", "condition": {"kind": "turn_at_least", "turn": 4}},
        "o turno for antes do 4",
    ),
    (
        {"kind": "not", "condition": {"kind": "any", "of": [{"kind": "turn_at_least", "turn": 4}]}},
        "nenhuma destas valer: o turno for 4 ou mais",
    ),
    (
        {"kind": "not", "condition": {"kind": "all", "of": [{"kind": "turn_at_least", "turn": 4}]}},
        "nem todas estas valerem: o turno for 4 ou mais",
    ),
    (
        {
            "kind": "not",
            "condition": {"kind": "not", "condition": {"kind": "npc_down", "npc_id": "ferreiro"}},
        },
        "Bram tiver caído",
    ),
]


@pytest.mark.parametrize(("data", "phrase"), CONDITIONS)
def test_conditions_of_beats_and_facts(phrases, data, phrase):
    assert phrases.condition(TypeAdapter(Condition).validate_python(data)) == phrase


def test_every_condition_kind_has_a_phrase():
    assert {d["kind"] for d, _ in CONDITIONS} == kinds_of(Condition, "kind")
    assert kinds_of(RuleCondition, "kind") == kinds_of(Condition, "kind")


def test_a_rule_condition_on_the_actor_says_that_person(phrases):
    actor = {"kind": "resource_at_least", "who": "actor", "resource": "STRESS", "value": 10}
    assert (
        phrases.condition(TypeAdapter(RuleCondition).validate_python(actor))
        == "essa pessoa tiver Estresse de pelo menos 10"
    )
    carries = {"kind": "carries_item", "who": "actor", "item": "Corda"}
    assert (
        phrases.condition(TypeAdapter(RuleCondition).validate_python(carries))
        == "essa pessoa carregar Corda"
    )


def test_a_hidden_fact_does_not_leak_through_a_condition(campaign_data, rules_data):
    hidden = Phrases(
        Campaign.model_validate(campaign_data), RuleSystem.model_validate(rules_data), False
    )
    condition = {"kind": "fact_revealed", "fact_id": "sacerdote-segredo"}
    assert (
        hidden.condition(TypeAdapter(Condition).validate_python(condition))
        == "um fato oculto já tiver sido revelado"
    )


def test_a_list_of_conditions_joins_with_and(phrases, campaign_data):
    beat = Campaign.model_validate(campaign_data).beats[0]
    assert phrases.conditions(beat.complete_when) == (
        "o grupo estiver em Vila de Pedra Alta e algum personagem tiver passado num teste de Persuadir em Vila de Pedra Alta"
    )


EFFECTS = [
    (
        {"effect": "change_resource", "target": "each_character", "resource": "STRESS", "by": "1"},
        "cada personagem ganha 1 de Estresse",
    ),
    (
        {"effect": "change_resource", "target": "actor", "resource": "STRESS", "by": "-5"},
        "essa pessoa perde 5 de Estresse",
    ),
    (
        {"effect": "change_resource", "target": "actor", "resource": "STRESS", "by": "1d4"},
        "o recurso Estresse dessa pessoa muda em 1d4",
    ),
    (
        {
            "effect": "set_resource",
            "target": "npc",
            "npc_id": "ferreiro",
            "resource": "STRESS",
            "to": "0",
        },
        "o recurso Estresse de Bram passa a 0",
    ),
    (
        {"effect": "damage", "target": "npcs_here", "amount": "1d4 + FOR"},
        "cada NPC do local sofre dano igual a 1d4 + o seu valor de Força",
    ),
    ({"effect": "heal", "target": "actor", "amount": "2"}, "essa pessoa recupera 2 de vida"),
    (
        {"effect": "heal", "target": "each_character", "amount": "FOR"},
        "cada personagem recupera vida igual ao seu valor de Força",
    ),
    (
        {"effect": "damage", "target": "actor", "amount": "max(1, FOR)"},
        "essa pessoa sofre dano igual a (o maior entre 1 e o seu valor de Força)",
    ),
    (
        {"effect": "change_resource", "target": "actor", "resource": "STRESS", "by": "FOR"},
        "essa pessoa ganha Estresse igual ao seu valor de Força",
    ),
    (
        {"effect": "change_resource", "target": "actor", "resource": "STRESS", "by": "-(FOR + 1)"},
        "essa pessoa perde Estresse igual ao seu valor de Força + 1",
    ),
    (
        {"effect": "set_resource", "target": "actor", "resource": "STRESS", "to": "FOR"},
        "o recurso Estresse dessa pessoa passa a ser igual ao seu valor de Força",
    ),
    (
        {"effect": "change_disposition", "target": "npcs_here", "by": "-FOR"},
        "o humor de cada NPC do local com o grupo piora tanto quanto o seu valor de Força",
    ),
    ({"effect": "damage", "target": "actor", "amount": "1d4 +"}, "essa pessoa sofre 1d4 + de dano"),
    (
        {"effect": "change_disposition", "target": "npc", "npc_id": "sacerdote", "by": "-2"},
        "o humor de Irmão Vael com o grupo piora em 2",
    ),
    (
        {"effect": "change_disposition", "target": "npcs_here", "by": "3"},
        "o humor de cada NPC do local com o grupo melhora em 3",
    ),
    (
        {"effect": "change_disposition", "target": "npcs_here", "by": "1d4"},
        "o humor de cada NPC do local com o grupo muda em 1d4",
    ),
    (
        {"effect": "give_item", "target": "each_character", "item": "punhos"},
        "cada personagem recebe Punhos",
    ),
    ({"effect": "take_item", "target": "actor", "item": "tocha"}, "essa pessoa perde tocha"),
    ({"effect": "reveal_fact", "fact_id": "ferreiro-segredo"}, None),
    ({"effect": "activate_beat", "beat_id": "chegada"}, "o marco «Chegada à vila» é ativado"),
    (
        {"effect": "complete_beat", "beat_id": "chegada"},
        "o marco «Chegada à vila» é concluído",
    ),
    ({"effect": "fail_beat", "beat_id": "chegada"}, "o marco «Chegada à vila» falha"),
]


@pytest.mark.parametrize(("data", "phrase"), [e for e in EFFECTS if e[1] is not None])
def test_effects(phrases, data, phrase):
    assert phrases.effect(TypeAdapter(Effect).validate_python(data)) == phrase


def test_a_revealed_fact_is_named_by_its_text_cut_short(phrases, campaign_data):
    fact = Campaign.model_validate(campaign_data).facts[0]
    said = phrases.effect(
        TypeAdapter(Effect).validate_python({"effect": "reveal_fact", "fact_id": fact.id})
    )
    assert said.startswith("o fato «")
    assert said.endswith("» é revelado")
    assert len(said) <= len("o fato «» é revelado") + 60


def test_every_effect_kind_has_a_phrase():
    assert {d["effect"] for d, _ in EFFECTS} == kinds_of(Effect, "effect")


@pytest.mark.parametrize(
    ("formula", "phrase"),
    [
        ("2d6 + FOR - STRESS / 3", "2d6 + Força \u2212 Estresse / 3"),
        ("(FOR + 1) * 2", "(Força + 1) \u00d7 2"),
        ("FOR - (AGI - 1)", "Força \u2212 (Agilidade \u2212 1)"),
        ("-FOR", "\u2212Força"),
        ("min(1, FOR, 3)", "o menor entre 1, Força e 3"),
        ("max(1, STRESS)", "o maior entre 1 e Estresse"),
        ("clamp(FOR, 0, 3)", "Força, no mínimo 0 e no máximo 3"),
        ("if FOR >= 3 then 1d8 else 1d6", "se Força ≥ 3, então 1d8, senão 1d6"),
        ("2 + if FOR == 1 then 1 else 0", "2 + (se Força = 1, então 1, senão 0)"),
        ("XIS + 1", "XIS + 1"),  # nome desconhecido fica como está
        ("2d6 +", "2d6 +"),  # fórmula inválida fica como está
    ],
)
def test_formulas(phrases, formula, phrase):
    assert phrases.formula(formula) == phrase


def test_a_formula_inside_a_sentence_puts_ifs_and_functions_in_parentheses(phrases):
    assert phrases.formula("max(1, FOR)", inline=True) == "(o maior entre 1 e Força)"
    assert phrases.formula("1d4 + FOR", inline=True) == "1d4 + Força"


def test_a_whole_rule(phrases):
    rule = Rule.model_validate(
        {
            "id": "estafa",
            "name": "Estafa",
            "on": {"event": "resource_changed", "resource": "STRESS", "direction": "up"},
            "when": [
                {"kind": "resource_at_least", "who": "actor", "resource": "STRESS", "value": 10},
                {"kind": "not", "condition": {"kind": "at_location", "location_id": "vila"}},
            ],
            "do": [
                {"effect": "change_resource", "target": "actor", "resource": "STRESS", "by": "-5"},
                {"effect": "damage", "target": "actor", "amount": "if FOR >= 3 then 1d4 else 1d6"},
            ],
        }
    )
    assert phrases.rule(rule) == (
        "Quando alguém ganhar Estresse, se essa pessoa tiver Estresse de pelo menos 10 e o grupo não "
        "estiver em Vila de Pedra Alta, essa pessoa perde 5 de Estresse e essa pessoa sofre "
        "dano igual a (se o seu valor de Força ≥ 3, então 1d4, senão 1d6)."
    )


def test_a_rule_without_conditions_has_no_if(phrases):
    rule = Rule.model_validate(
        {"id": "r", "name": "R", "on": {"event": "turn_end"}, "do": [EFFECTS[0][0]]}
    )
    assert phrases.rule(rule) == "Ao fim de cada turno, cada personagem ganha 1 de Estresse."


def test_ids_that_do_not_exist_stay_visible(phrases):
    condition = TypeAdapter(Condition).validate_python(
        {"kind": "at_location", "location_id": "nada"}
    )
    assert phrases.condition(condition) == "o grupo estiver em nada"


def test_of_contracts_with_that_person(phrases):
    effect = TypeAdapter(Effect).validate_python(
        {
            "effect": "set_resource",
            "target": "actor",
            "resource": "STRESS",
            "to": "max(0, STRESS - 2)",
        }
    )
    assert (
        phrases.effect(effect)
        == "o recurso Estresse dessa pessoa passa a ser igual a (o maior entre 0 e o seu valor de Estresse \u2212 2)"
    )


# --- bordas -------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("data", "phrase"),
    [
        (
            {"event": "check", "skill_id": "lutar", "passed": False},
            "Quando alguém fizer um teste de Lutar e falhar",
        ),
        (
            {"event": "reveal", "fact_id": "sacerdote-segredo"},
            "Quando o fato «Irmão Vael é o líder do culto.» for revelado",
        ),
        ({"event": "beat_done", "beat_id": "nada"}, "Quando o marco «nada» for concluído"),
        ({"event": "reveal", "fact_id": "nada"}, "Quando o fato «nada» for revelado"),
        ({"event": "check", "skill_id": "nada"}, "Quando alguém fizer um teste de nada"),
        ({"event": "item_lost", "item": "nada"}, "Quando alguém perder nada"),
        (
            {"event": "resource_changed", "resource": "NADA", "direction": "down"},
            "Quando alguém perder NADA",
        ),
    ],
)
def test_trigger_edges_and_unknown_ids(phrases, data, phrase):
    assert phrases.trigger(TypeAdapter(Trigger).validate_python(data)) == phrase


@pytest.mark.parametrize(
    ("data", "phrase"),
    [
        ({"kind": "npc_down", "npc_id": "nada"}, "nada tiver caído"),
        ({"kind": "beat_done", "beat_id": "nada"}, "o marco «nada» estiver concluído"),
        (
            {"kind": "check_passed", "skill_id": "nada", "location_id": "lugar"},
            "algum personagem tiver passado num teste de nada em lugar",
        ),
        (
            {
                "kind": "resource_at_most",
                "who": "npc",
                "npc_id": "nada",
                "resource": "NADA",
                "value": 0,
            },
            "nada tiver NADA de no máximo 0",
        ),
    ],
)
def test_ids_that_do_not_exist_stay_visible_in_every_condition(phrases, data, phrase):
    assert phrases.condition(TypeAdapter(Condition).validate_python(data)) == phrase


@pytest.mark.parametrize(
    ("data", "phrase"),
    [
        (
            {"effect": "damage", "target": "npc", "npc_id": "nada", "amount": "1"},
            "nada sofre 1 de dano",
        ),
        ({"effect": "reveal_fact", "fact_id": "nada"}, "o fato «nada» é revelado"),
        ({"effect": "fail_beat", "beat_id": "nada"}, "o marco «nada» falha"),
        (
            {"effect": "change_resource", "target": "actor", "resource": "NADA", "by": "2"},
            "essa pessoa ganha 2 de NADA",
        ),
    ],
)
def test_ids_that_do_not_exist_stay_visible_in_every_effect(phrases, data, phrase):
    assert phrases.effect(TypeAdapter(Effect).validate_python(data)) == phrase


def fact_phrases(campaign_data, rules_data, text: str) -> str:
    campaign_data["facts"][0]["text"] = text
    say = Phrases(Campaign.model_validate(campaign_data), RuleSystem.model_validate(rules_data))
    fact_id = campaign_data["facts"][0]["id"]
    return say.effect(
        TypeAdapter(Effect).validate_python({"effect": "reveal_fact", "fact_id": fact_id})
    )


def test_a_fact_of_exactly_60_characters_is_not_cut(campaign_data, rules_data):
    text = "a" * 60
    assert fact_phrases(campaign_data, rules_data, text) == f"o fato «{text}» é revelado"


def test_a_fact_of_61_characters_is_cut_to_59_and_an_ellipsis(campaign_data, rules_data):
    text = "a" * 59 + "bc"
    assert fact_phrases(campaign_data, rules_data, text) == f"o fato «{'a' * 59}…» é revelado"


@pytest.mark.parametrize(
    ("data", "phrase"),
    [
        (
            {
                "kind": "not",
                "condition": {
                    "kind": "resource_at_least",
                    "who": "actor",
                    "resource": "STRESS",
                    "value": 3,
                },
            },
            "essa pessoa não tiver Estresse de pelo menos 3",
        ),
        (
            {
                "kind": "any",
                "of": [
                    {"kind": "resource_at_most", "who": "actor", "resource": "STRESS", "value": 1},
                    {"kind": "at_location", "location_id": "vila"},
                ],
            },
            "ao menos uma destas valer: essa pessoa tiver Estresse de no máximo 1; "
            "o grupo estiver em Vila de Pedra Alta",
        ),
        (
            {
                "kind": "not",
                "condition": {
                    "kind": "all",
                    "of": [
                        {
                            "kind": "resource_at_least",
                            "who": "actor",
                            "resource": "STRESS",
                            "value": 3,
                        },
                        {"kind": "not", "condition": {"kind": "npc_down", "npc_id": "ferreiro"}},
                    ],
                },
            },
            "nem todas estas valerem: essa pessoa tiver Estresse de pelo menos 3; Bram não tiver caído",
        ),
    ],
)
def test_rule_combinators_carry_the_actor(phrases, data, phrase):
    assert phrases.condition(TypeAdapter(RuleCondition).validate_python(data)) == phrase


@pytest.mark.parametrize(
    ("formula", "phrase"),
    [
        ("-(FOR + 1)", "\u2212(Força + 1)"),
        ("-(2 * FOR)", "\u2212(2 \u00d7 Força)"),
        ("-max(1, FOR)", "\u2212(o maior entre 1 e Força)"),
        ("FOR - AGI - 1", "Força \u2212 Agilidade \u2212 1"),
        ("FOR / (AGI * 2)", "Força / (Agilidade \u00d7 2)"),
        ("FOR * AGI / 2", "Força \u00d7 Agilidade / 2"),
        ("(FOR - 1) * 2", "(Força \u2212 1) \u00d7 2"),
        ("clamp(FOR, 0, 3) + 1", "(Força, no mínimo 0 e no máximo 3) + 1"),
        ("(if FOR > 1 then 1 else 2) + 3", "(se Força > 1, então 1, senão 2) + 3"),
        (
            "if FOR < 1 then 1 else if AGI <= 1 then 2 else 3",
            "se Força < 1, então 1, senão se Agilidade ≤ 1, então 2, senão 3",
        ),
        ("if FOR + 1 > 2 then 1 else 0", "se Força + 1 > 2, então 1, senão 0"),
    ],
)
def test_formula_precedence_and_nesting(phrases, formula, phrase):
    assert phrases.formula(formula) == phrase


def test_an_invalid_amount_is_not_taken_for_a_number(phrases):
    effect = TypeAdapter(Effect).validate_python(
        {"effect": "change_resource", "target": "actor", "resource": "STRESS", "by": "2d6 +"}
    )
    assert phrases.effect(effect) == "o recurso Estresse dessa pessoa muda em 2d6 +"


def test_a_rule_with_no_conditions_and_several_effects_joins_them_with_commas(phrases):
    rule = Rule.model_validate(
        {
            "id": "r",
            "name": "R",
            "on": {"event": "damage"},
            "do": [
                {"effect": "heal", "target": "actor", "amount": "1"},
                {"effect": "complete_beat", "beat_id": "chegada"},
                {"effect": "give_item", "target": "actor", "item": "punhos"},
            ],
        }
    )
    assert phrases.rule(rule) == (
        "Quando alguém sofrer dano, essa pessoa recupera 1 de vida, o marco «Chegada à vila» é "
        "concluído e essa pessoa recebe Punhos."
    )


@pytest.mark.parametrize(
    ("data", "phrase"),
    [
        (
            {"kind": "check_passed", "skill_id": "lutar"},
            "nenhum personagem tiver passado num teste de Lutar",
        ),
        (
            {"kind": "resource_at_least", "who": "any_character", "resource": "STRESS", "value": 5},
            "nenhum personagem tiver Estresse de pelo menos 5",
        ),
        (
            {
                "kind": "resource_at_most",
                "who": "every_character",
                "resource": "STRESS",
                "value": 2,
            },
            "nem todos os personagens tiverem Estresse de no máximo 2",
        ),
        (
            {
                "kind": "resource_at_least",
                "who": "npc",
                "npc_id": "ferreiro",
                "resource": "STRESS",
                "value": 1,
            },
            "Bram não tiver Estresse de pelo menos 1",
        ),
        (
            {"kind": "carries_item", "who": "any_character", "item": "Corda"},
            "nenhum personagem carregar Corda",
        ),
        (
            {
                "kind": "attribute_at_least",
                "who": "every_character",
                "attribute": "FOR",
                "value": 3,
            },
            "nem todos os personagens tiverem Força de pelo menos 3",
        ),
        ({"kind": "npc_hostile", "npc_id": "ferreiro"}, "Bram não estiver hostil"),
        (
            {"kind": "beat_failed", "beat_id": "chegada"},
            "o marco «Chegada à vila» não tiver falhado",
        ),
        (
            {"kind": "fact_revealed", "fact_id": "sacerdote-segredo"},
            "o fato «Irmão Vael é o líder do culto.» ainda não tiver sido revelado",
        ),
    ],
)
def test_negating_a_quantified_condition_changes_the_subject(phrases, data, phrase):
    """ "algum personagem não tiver" diria "um deles não tem"; o motor diz "nenhum tem"."""
    negated = {"kind": "not", "condition": data}
    assert phrases.condition(TypeAdapter(Condition).validate_python(negated)) == phrase


def test_a_double_negation_comes_back_to_the_original(phrases):
    data = {
        "kind": "not",
        "condition": {"kind": "not", "condition": {"kind": "check_passed", "skill_id": "lutar"}},
    }
    assert (
        phrases.condition(TypeAdapter(Condition).validate_python(data))
        == "algum personagem tiver passado num teste de Lutar"
    )


def test_a_combinator_beside_other_conditions_goes_in_parentheses(phrases):
    conditions = [
        TypeAdapter(Condition).validate_python(c)
        for c in (
            {"kind": "at_location", "location_id": "vila"},
            {
                "kind": "any",
                "of": [
                    {"kind": "npc_down", "npc_id": "ferreiro"},
                    {"kind": "turn_at_least", "turn": 2},
                ],
            },
        )
    ]
    assert phrases.conditions(conditions) == (
        "o grupo estiver em Vila de Pedra Alta e "
        "(ao menos uma destas valer: Bram tiver caído; o turno for 2 ou mais)"
    )


def test_a_combinator_inside_another_goes_in_parentheses(phrases):
    data = {
        "kind": "all",
        "of": [
            {"kind": "any", "of": [{"kind": "npc_down", "npc_id": "ferreiro"}]},
            {"kind": "at_location", "location_id": "vila"},
        ],
    }
    assert phrases.condition(TypeAdapter(Condition).validate_python(data)) == (
        "todas estas valerem: (ao menos uma destas valer: Bram tiver caído); "
        "o grupo estiver em Vila de Pedra Alta"
    )


def test_a_combinator_alone_in_a_rule_goes_in_parentheses(phrases):
    rule = Rule.model_validate(
        {
            "id": "r",
            "name": "R",
            "on": {"event": "turn_end"},
            "when": [{"kind": "any", "of": [{"kind": "npc_down", "npc_id": "ferreiro"}]}],
            "do": [{"effect": "reveal_fact", "fact_id": "segredo-culto"}],
        }
    )
    assert phrases.rule(rule).startswith(
        "Ao fim de cada turno, se (ao menos uma destas valer: Bram tiver caído), "
    )


@pytest.mark.parametrize(
    ("formula", "phrase"),
    [
        ("max(min(FOR, 2), 1)", "o maior entre (o menor entre Força e 2) e 1"),
        (
            "max(if FOR > 1 then 1 else 2, 0)",
            "o maior entre (se Força > 1, então 1, senão 2) e 0",
        ),
        (
            "if FOR > 1 then max(FOR, 2) else 0",
            "se Força > 1, então (o maior entre Força e 2), senão 0",
        ),
    ],
)
def test_ifs_and_functions_inside_others_go_in_parentheses(phrases, formula, phrase):
    assert phrases.formula(formula) == phrase


@pytest.mark.parametrize(
    ("data", "phrase"),
    [
        (
            {"effect": "change_resource", "target": "actor", "resource": "STRESS", "by": "0"},
            "o recurso Estresse dessa pessoa não muda",
        ),
        (
            {"effect": "change_disposition", "target": "npc", "npc_id": "ferreiro", "by": "0"},
            "o humor de Bram com o grupo não muda",
        ),
        (
            {"effect": "change_disposition", "target": "actor", "by": "1"},
            "o humor dessa pessoa com o grupo melhora em 1",
        ),
    ],
)
def test_a_zero_step_does_not_change_and_the_mood_contracts(phrases, data, phrase):
    assert phrases.effect(TypeAdapter(Effect).validate_python(data)) == phrase


def test_a_cut_fact_drops_the_space_before_the_ellipsis(campaign_data, rules_data):
    text = "a" * 58 + " bc"
    assert fact_phrases(campaign_data, rules_data, text) == f"o fato «{'a' * 58}…» é revelado"


def test_without_fact_text_a_fact_is_hidden(campaign_data, rules_data):
    say = Phrases(
        Campaign.model_validate(campaign_data),
        RuleSystem.model_validate(rules_data),
        fact_text=False,
    )
    fact_id = campaign_data["facts"][0]["id"]
    reveal = TypeAdapter(Effect).validate_python({"effect": "reveal_fact", "fact_id": fact_id})
    on_reveal = TypeAdapter(Trigger).validate_python({"event": "reveal", "fact_id": fact_id})
    assert say.effect(reveal) == "um fato oculto é revelado"
    assert say.trigger(on_reveal) == "Quando um fato oculto for revelado"


def test_a_talk_trigger_names_the_topic_by_its_label(campaign_data, rules_data):
    campaign_data["npcs"][0]["talk"] = {
        "topics": [{"id": "oficio", "label": "O ofício", "text": "Forjo o que a vila precisa."}]
    }
    named = Phrases(Campaign.model_validate(campaign_data), RuleSystem.model_validate(rules_data))
    trigger = TypeAdapter(Trigger).validate_python(
        {"event": "talk", "npc_id": "ferreiro", "topic_id": "oficio"}
    )
    assert named.trigger(trigger) == "Quando alguém falar com Bram sobre «O ofício»"


def test_a_talk_trigger_keeps_the_id_of_a_topic_that_is_gone(phrases):
    trigger = TypeAdapter(Trigger).validate_python(
        {"event": "talk", "npc_id": "ferreiro", "topic_id": "sumiu"}
    )
    assert phrases.trigger(trigger) == "Quando alguém falar com Bram sobre «sumiu»"


# --- ações próprias -----------------------------------------------------------------


def _action(*steps, **fields):
    base = {"id": "feitico", "name": "Lançar feitiço", "steps": list(steps)}
    return Action.model_validate({**base, **fields})


def test_an_action_says_who_pays_and_who_is_hit(phrases):
    action = _action(
        {"effect": "change_resource", "target": "actor", "resource": "STRESS", "by": "1"},
        {"effect": "damage", "target": "param", "amount": "2d6"},
        param="npc",
    )
    assert phrases.action(action) == (
        "Lançar feitiço (alvo: um NPC daqui): quem usa ganha 1 de Estresse "
        "e o alvo escolhido sofre 2d6 de dano."
    )


def test_the_chosen_target_takes_the_contracted_preposition(phrases):
    """ "de o alvo escolhido" não existe em português: é "do alvo escolhido"."""
    mood = {"effect": "change_disposition", "target": "param", "by": "-1"}
    assert phrases.effect(TypeAdapter(Effect).validate_python(mood)) == (
        "o humor do alvo escolhido com o grupo piora em 1"
    )
    resource = {"effect": "set_resource", "target": "param", "resource": "STRESS", "to": "0"}
    assert phrases.effect(TypeAdapter(Effect).validate_python(resource)) == (
        "o recurso Estresse do alvo escolhido passa a 0"
    )
    action = _action(mood, param="npc")
    assert phrases.action(action) == (
        "Lançar feitiço (alvo: um NPC daqui): o humor do alvo escolhido com o grupo piora em 1."
    )


def test_who_uses_the_action_keeps_its_own_preposition(phrases):
    resource = _action(
        {"effect": "set_resource", "target": "actor", "resource": "STRESS", "to": "0"}
    )
    assert phrases.action(resource) == ("Lançar feitiço: o recurso Estresse de quem usa passa a 0.")


def test_a_check_step_says_what_follows_each_result(phrases):
    check = {
        "effect": "check",
        "skill": "lutar",
        "difficulty": "dificil",
        "on_pass": [{"effect": "heal", "target": "actor", "amount": "1"}],
        "on_fail": [{"effect": "damage", "target": "actor", "amount": "1"}],
    }
    assert phrases.action(_action(check)) == (
        "Lançar feitiço: testa Lutar (Difícil); se passar, quem usa recupera 1 de vida; "
        "se falhar, quem usa sofre 1 de dano."
    )
    bare = {"effect": "check", "skill": "lutar", "difficulty": "normal"}
    assert phrases.action(_action(bare)).endswith("testa Lutar (Normal).")


def test_a_move_step_goes_to_the_named_or_the_chosen_place(phrases):
    fixed = _action({"effect": "move", "to_location_id": "floresta"})
    assert phrases.action(fixed) == "Lançar feitiço: o grupo vai para Floresta Cinzenta."
    chosen = _action({"effect": "move"}, param="location")
    assert phrases.action(chosen) == (
        "Lançar feitiço (alvo: um local): o grupo vai para o local escolhido."
    )


def test_a_host_action_says_so(phrases):
    action = _action({"effect": "damage", "target": "each_character", "amount": "1"}, role="host")
    assert phrases.action(action) == (
        "Lançar feitiço (só o anfitrião): cada personagem sofre 1 de dano."
    )


def _check(**fields) -> dict:
    return {
        "effect": "check",
        "target": "each_character",
        "skill": "lutar",
        "difficulty": "normal",
        **fields,
    }


_HURT = {"effect": "damage", "target": "actor", "amount": "1d4"}
_LOSE = {"effect": "change_resource", "target": "each_character", "resource": "STRESS", "by": "-1"}


@pytest.mark.parametrize(
    ("effects", "expected"),
    [
        ([_check()], "cada personagem testa Lutar (Normal)"),
        (
            [_check(on_fail=[_HURT])],
            "cada personagem testa Lutar (Normal); se falhar, quem testou sofre 1d4 de dano",
        ),
        (
            [_check(on_pass=[_LOSE], on_fail=[_HURT])],
            "cada personagem testa Lutar (Normal); se passar, cada personagem perde 1 de Estresse; "
            "se falhar, quem testou sofre 1d4 de dano",
        ),
        (  # com algo depois, os ramos vão entre parênteses: o efeito seguinte não é de quem falhou
            [_check(on_fail=[_HURT]), _LOSE],
            "cada personagem testa Lutar (Normal; se falhar, quem testou sofre 1d4 de dano) e "
            "cada personagem perde 1 de Estresse",
        ),
    ],
)
def test_a_rule_that_tests_says_who_tests_and_what_follows(phrases, effects, expected):
    found = Rule.model_validate({"id": "r", "name": "R", "on": {"event": "move"}, "do": effects})
    assert phrases.rule(found) == f"Quando o grupo mudar de local, {expected}."


def test_who_the_event_affected_can_be_the_one_who_tests(phrases):
    found = Rule.model_validate(
        {"id": "r", "name": "R", "on": {"event": "damage"}, "do": [_check(target="actor")]}
    )
    assert phrases.rule(found) == "Quando alguém sofrer dano, essa pessoa testa Lutar (Normal)."


def test_the_otherwise_closes_the_sentence(phrases):
    found = Rule.model_validate(
        {
            "id": "r",
            "name": "R",
            "on": {"event": "move"},
            "when": [{"kind": "turn_at_least", "turn": 5}],
            "do": [_check(on_fail=[_HURT])],
            "otherwise": [_LOSE],
        }
    )
    # O ramo do teste vai entre parênteses: o "senão" é da regra, não de quem passou.
    assert phrases.rule(found) == (
        "Quando o grupo mudar de local, se o turno for 5 ou mais, cada personagem testa Lutar "
        "(Normal; se falhar, quem testou sofre 1d4 de dano); senão, cada personagem perde 1 de Estresse."
    )
