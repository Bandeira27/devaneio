"""A conferência das regras na carga: referências, actor, sigilo e fórmulas dos efeitos."""

import pytest
from pydantic import ValidationError

from devaneio.rules import (
    Cycle,
    Issue,
    RuleSystem,
    builtin_rules_dict,
    campaign_cycles,
    campaign_issues,
    load_rules_extending,
    validate_campaign_against_rules,
    validate_rules,
)
from devaneio.schema import Campaign, Rule
from devaneio.schema.rule import MAX_EFFECTS, MAX_RULES

STRESS = {"id": "STRESS", "name": "Estresse", "max": 10}
SECRET = {"id": "SEGREDO", "name": "Segredo", "max": 3, "visible_to": "host"}
RAISE = {"effect": "change_resource", "target": "each_character", "resource": "STRESS", "by": "1"}


def rule(**fields) -> dict:
    return {"id": "r", "name": "R", "on": {"event": "turn_end"}, "do": [RAISE], **fields}


def system_errors(rules_data, *rules) -> list[str]:
    rules_data["resources"] = [STRESS, SECRET]
    rules_data["rules"] = list(rules)
    return validate_rules(RuleSystem.model_validate(rules_data))


def campaign_errors(campaign_data, rules_data, *rules) -> list[str]:
    rules_data["resources"] = [STRESS, SECRET]
    campaign_data["rules"] = list(rules)
    system = RuleSystem.model_validate(rules_data)
    return validate_campaign_against_rules(Campaign.model_validate(campaign_data), system)


def test_a_coherent_rule_has_no_errors(campaign_data, rules_data):
    medo = rule(
        id="medo",
        on={"event": "move", "to_location_id": "ruinas"},
        when=[
            {"kind": "resource_at_most", "who": "any_character", "resource": "STRESS", "value": 9}
        ],
    )
    assert campaign_errors(campaign_data, rules_data, medo) == []


def test_system_rules_cannot_cite_what_only_the_campaign_has(rules_data):
    cites = rule(
        on={"event": "move", "to_location_id": "ruinas"},
        when=[{"kind": "beat_done", "beat_id": "chegada"}],
        do=[{"effect": "reveal_fact", "fact_id": "segredo"}],
    )
    assert system_errors(rules_data, cites) == [
        "regra 'r' (sistema): regra do sistema não pode citar o local 'ruinas', que é da campanha",
        "regra 'r' (sistema): regra do sistema não pode citar o marco 'chegada', que é da campanha",
        "regra 'r' (sistema): regra do sistema não pode citar o fato 'segredo', que é da campanha",
    ]


def test_campaign_rules_must_cite_what_exists(campaign_data, rules_data):
    broken = rule(
        on={"event": "check", "skill_id": "magia"},
        when=[{"kind": "any", "of": [{"kind": "npc_down", "npc_id": "ninguem"}]}],
        do=[
            {"effect": "complete_beat", "beat_id": "nada"},
            {
                "effect": "change_resource",
                "target": "npc",
                "npc_id": "fantasma",
                "resource": "OURO",
                "by": "1",
            },
        ],
    )
    assert campaign_errors(campaign_data, rules_data, broken) == [
        "regra 'r' (campanha): habilidade 'magia' não existe",
        "regra 'r' (campanha): npc 'ninguem' não existe",
        "regra 'r' (campanha): marco 'nada' não existe",
        "regra 'r' (campanha): recurso 'OURO' não existe",
        "regra 'r' (campanha): npc 'fantasma' não existe",
    ]


def test_the_new_condition_kinds_must_cite_what_exists(campaign_data, rules_data):
    broken = rule(
        when=[
            {"kind": "fact_revealed", "fact_id": "nada"},
            {"kind": "npc_hostile", "npc_id": "ninguem"},
            {"kind": "beat_active", "beat_id": "nenhum"},
            {"kind": "beat_failed", "beat_id": "outro"},
            {"kind": "attribute_at_least", "who": "any_character", "attribute": "SOR", "value": 1},
        ]
    )
    assert campaign_errors(campaign_data, rules_data, broken) == [
        "regra 'r' (campanha): fato 'nada' não existe",
        "regra 'r' (campanha): npc 'ninguem' não existe",
        "regra 'r' (campanha): marco 'nenhum' não existe",
        "regra 'r' (campanha): marco 'outro' não existe",
        "regra 'r' (campanha): atributo 'SOR' não existe",
    ]


def test_a_system_rule_asks_items_and_attributes(rules_data):
    asks = rule(
        when=[
            {"kind": "carries_item", "who": "any_character", "item": "adaga"},
            {"kind": "attribute_at_most", "who": "every_character", "attribute": "FOR", "value": 2},
        ]
    )
    assert system_errors(rules_data, asks) == []


@pytest.mark.parametrize(
    "asks",
    [
        {"kind": "carries_item", "who": "actor", "item": "Corda"},
        {"kind": "attribute_at_least", "who": "actor", "attribute": "FOR", "value": 1},
    ],
)
def test_items_and_attributes_of_the_actor_need_an_event_with_one(campaign_data, rules_data, asks):
    (error,) = campaign_errors(campaign_data, rules_data, rule(when=[asks]))
    assert "este gatilho não tem 'essa pessoa'" in error
    fine = rule(on={"event": "damage"}, when=[asks])
    assert campaign_errors(campaign_data, rules_data, fine) == []


def test_beats_facts_and_topics_only_cite_attributes_of_the_system(campaign_data, rules_data):
    wanted = {"kind": "attribute_at_least", "who": "any_character", "attribute": "SOR", "value": 1}
    campaign_data["beats"][0]["activate_when"] = [{"kind": "not", "condition": wanted}]
    assert campaign_errors(campaign_data, rules_data) == [
        "marco 'chegada', activate_when: atributo 'SOR' não existe"
    ]
    wanted["attribute"] = "FOR"
    assert campaign_errors(campaign_data, rules_data) == []


@pytest.mark.parametrize("event", ["move", "turn_end", "beat_done", "reveal"])
def test_actor_only_where_the_event_has_one(campaign_data, rules_data, event):
    uses_actor = rule(
        on={"event": event},
        when=[{"kind": "resource_at_least", "who": "actor", "resource": "STRESS", "value": 1}],
        do=[{"effect": "damage", "target": "actor", "amount": "1"}],
    )
    assert campaign_errors(campaign_data, rules_data, uses_actor) == [
        "regra 'r' (campanha): este gatilho não tem 'essa pessoa' (quem o evento afeta); "
        "escolha outro alvo ou outra condição"
    ]


@pytest.mark.parametrize(
    "event", ["check", "damage", "heal", "resource_changed", "item_gained", "item_lost"]
)
def test_actor_is_fine_where_the_event_has_one(campaign_data, rules_data, event):
    # mudar recurso privado não dispara regra: nenhum ciclo atrapalha a conferência do actor
    quiet = {"effect": "set_resource", "target": "actor", "resource": "SEGREDO", "to": "1"}
    uses_actor = rule(on={"event": event}, do=[quiet])
    assert campaign_errors(campaign_data, rules_data, uses_actor) == []


def test_a_private_resource_cannot_be_in_the_trigger_or_the_condition(campaign_data, rules_data):
    leaky = rule(
        on={"event": "resource_changed", "resource": "SEGREDO"},
        when=[
            {
                "kind": "not",
                "condition": {
                    "kind": "resource_at_least",
                    "who": "actor",
                    "resource": "SEGREDO",
                    "value": 1,
                },
            }
        ],
    )
    assert campaign_errors(campaign_data, rules_data, leaky) == [
        "regra 'r' (campanha): recurso 'SEGREDO' nem todos veem e não pode estar no gatilho; os efeitos o revelariam",
        "regra 'r' (campanha): recurso 'SEGREDO' nem todos veem e não pode estar na condição; os efeitos o revelariam",
    ]


def test_a_private_resource_can_be_the_target_of_an_effect(campaign_data, rules_data):
    hidden_change = rule(
        do=[
            {"effect": "set_resource", "target": "each_character", "resource": "SEGREDO", "to": "2"}
        ]
    )
    assert campaign_errors(campaign_data, rules_data, hidden_change) == []


def test_effect_formulas_are_checked_for_syntax_names_and_secrecy(campaign_data, rules_data):
    formulas = rule(
        do=[
            {"effect": "damage", "target": "each_character", "amount": "1d4 +"},
            {"effect": "heal", "target": "each_character", "amount": "XIS"},
            {"effect": "change_disposition", "target": "npcs_here", "by": "SEGREDO"},
            {
                "effect": "set_resource",
                "target": "each_character",
                "resource": "STRESS",
                "to": "clamp(FOR, 0, 10)",
            },
        ]
    )
    assert campaign_errors(campaign_data, rules_data, formulas) == [
        "regra 'r' (campanha), efeito 1: fórmula inválida: fim inesperado da expressão",
        "regra 'r' (campanha), efeito 2: fórmula usa 'XIS', que não é atributo nem recurso",
        "regra 'r' (campanha), efeito 3: fórmula usa 'SEGREDO', que nem todos veem; o resultado o revelaria",
    ]


def test_system_rule_formulas_are_checked_with_the_system(rules_data):
    assert system_errors(
        rules_data, rule(do=[{"effect": "damage", "target": "each_character", "amount": "6 / 0"}])
    ) == ["regra 'r' (sistema), efeito 1: fórmula inválida: divisão por zero na posição 2"]


def test_rule_ids_are_unique_between_system_and_campaign(campaign_data, rules_data):
    rules_data["rules"] = [rule(id="medo")]
    errors = campaign_errors(
        campaign_data, rules_data, rule(id="medo"), rule(id="estafa"), rule(id="estafa")
    )
    assert "rules: id duplicado 'estafa' (2 vezes)" in errors
    assert "rules: id 'medo' é também uma regra do sistema" in errors


@pytest.mark.parametrize(
    ("fields", "message"),
    [
        ({"do": []}, r"at least 1 item"),
        (
            {"do": [{"effect": "damage", "target": "npc", "amount": "1"}]},
            r"npc_id vai junto com target = npc",
        ),
        (
            {"do": [{"effect": "damage", "target": "actor", "npc_id": "x", "amount": "1"}]},
            r"npc_id vai junto com target = npc",
        ),
        ({"on": {"event": "explode"}}, r"on"),
        (
            {"on": {"event": "check", "location_id": "x"}},
            r"location_id",
        ),  # filtro fechado por evento
        ({"do": [{"effect": "give_item", "target": "actor", "item": ""}]}, r"item"),
        ({"cycle_ack": {"cycle": [], "reason": "x"}}, r"cycle"),
    ],
)
def test_malformed_rules_are_structural_errors(fields, message):
    with pytest.raises(ValidationError, match=message):
        Rule.model_validate(rule(**fields))


def test_an_extension_adds_and_replaces_rules():
    child = {
        "id": "meu",
        "extends": "default",
        "resources": [STRESS],
        "rules": [rule(id="cansaco")],
    }
    extended = load_rules_extending(child, builtin_rules_dict)
    assert [r.id for r in extended.rules] == ["cansaco"]


@pytest.mark.parametrize(
    ("effect", "message"),
    [
        (
            {"effect": "change_disposition", "target": "each_character", "by": "1"},
            "personagem não tem humor; o alvo de “Mudar o humor de um NPC” precisa ser um NPC",
        ),
        (
            {"effect": "give_item", "target": "npcs_here", "item": "x"},
            "NPC não tem inventário; o alvo de “Dar ou tirar um item” precisa ser um personagem",
        ),
        (
            {"effect": "take_item", "target": "npc", "npc_id": "ferreiro", "item": "x"},
            "NPC não tem inventário; o alvo de “Dar ou tirar um item” precisa ser um personagem",
        ),
    ],
)
def test_an_effect_on_someone_who_cannot_receive_it_is_refused(
    campaign_data, rules_data, effect, message
):
    assert campaign_errors(campaign_data, rules_data, rule(do=[effect])) == [
        f"regra 'r' (campanha): {message}"
    ]


def test_rules_have_a_ceiling_of_effects_and_files_of_rules():
    with pytest.raises(ValidationError, match=r"at most 16 items"):
        Rule.model_validate(rule(do=[RAISE] * (MAX_EFFECTS + 1)))
    many = [rule(id=f"r{i}") for i in range(MAX_RULES + 1)]
    with pytest.raises(ValidationError, match=r"at most 200 items"):
        Campaign.model_validate(
            {"id": "c", "title": "t", "premise": "p", "start_location_id": "a", "rules": many}
        )


def test_an_item_with_spaces_at_the_ends_is_refused():
    with pytest.raises(ValidationError, match=r"item"):
        Rule.model_validate(rule(do=[{"effect": "give_item", "target": "actor", "item": "tocha "}]))


# --- ciclos que o editor mostra --------------------------------------------------------

HEAL_ON_DAMAGE = {
    "on": {"event": "damage"},
    "do": [{"effect": "heal", "target": "actor", "amount": "1"}],
}
DAMAGE_ON_HEAL = {
    "on": {"event": "heal"},
    "do": [{"effect": "damage", "target": "actor", "amount": "1"}],
}


def cycles(campaign_data, rules_data, system_rules, campaign_rules) -> list[Cycle]:
    rules_data["resources"] = [STRESS, SECRET]
    rules_data["rules"] = system_rules
    campaign_data["rules"] = campaign_rules
    system = RuleSystem.model_validate(rules_data)
    return campaign_cycles(Campaign.model_validate(campaign_data), system)


def test_a_cycle_only_of_system_rules_is_not_the_campaigns(campaign_data, rules_data):
    estafa = rule(
        id="estafa",
        on={"event": "resource_changed", "resource": "STRESS"},
        do=[RAISE],
        cycle_ack={"cycle": ["estafa"], "reason": "termina"},
    )
    assert cycles(campaign_data, rules_data, [estafa], []) == []


def test_a_cycle_between_a_system_rule_and_a_campaign_rule_is_the_campaigns(
    campaign_data, rules_data
):
    system = rule(id="sistema", **HEAL_ON_DAMAGE)
    campaign = rule(id="campanha", **DAMAGE_ON_HEAL)
    (found,) = cycles(campaign_data, rules_data, [system], [campaign])
    assert sorted(found.rules) == ["campanha", "sistema"]
    assert found.confirmed is False


def test_a_campaign_ack_confirms_a_cycle_through_the_system(campaign_data, rules_data):
    system = rule(id="sistema", **HEAL_ON_DAMAGE)
    campaign = rule(
        id="campanha",
        **DAMAGE_ON_HEAL,
        cycle_ack={"cycle": ["sistema", "campanha"], "reason": "a vida acaba"},
    )
    (found,) = cycles(campaign_data, rules_data, [system], [campaign])
    assert found.confirmed is True


def issues(campaign_data, rules_data, *rules) -> list[Issue]:
    rules_data["resources"] = [STRESS, SECRET]
    campaign_data["rules"] = list(rules)
    system = RuleSystem.model_validate(rules_data)
    return campaign_issues(Campaign.model_validate(campaign_data), system)


def test_effect_errors_say_which_rule_and_effect_they_are_in(campaign_data, rules_data):
    fine = rule(id="boa")
    broken = rule(
        id="ruim",
        do=[
            RAISE,
            {"effect": "damage", "target": "each_character", "amount": "XIS"},
            {"effect": "complete_beat", "beat_id": "nada"},
        ],
    )
    found = issues(campaign_data, rules_data, fine, broken)
    assert [i.path for i in found] == ["rules.1.do.1", "rules.1.do.2"]


def test_trigger_and_condition_errors_say_which_rule_they_are_in(campaign_data, rules_data):
    fine = rule(id="boa")
    broken = rule(id="ruim", on={"event": "check", "skill_id": "magia"})
    assert [i.path for i in issues(campaign_data, rules_data, fine, broken)] == ["rules.1"]


def test_cycle_errors_say_the_first_campaign_rule_in_the_cycle(campaign_data, rules_data):
    fine = rule(id="boa")
    on_stress = {"event": "resource_changed", "resource": "STRESS"}
    loop = rule(id="estafa", on=on_stress)
    stale = rule(id="velha", cycle_ack={"cycle": ["velha"], "reason": "termina"})
    found = issues(campaign_data, rules_data, fine, loop, stale)
    assert [i.path for i in found] == ["rules.1", "rules.2"]


def test_errors_outside_one_rule_keep_an_empty_path_and_messages_match_the_plain_list(
    campaign_data, rules_data
):
    twin = rule(id="gemea")
    found = issues(campaign_data, rules_data, twin, twin)
    assert [i.path for i in found] == [""]
    assert [i.message for i in found] == campaign_errors(campaign_data, rules_data, twin, twin)


def test_a_cycle_error_says_it_is_a_cycle_and_which_rules_are_in_it(campaign_data, rules_data):
    a = rule(
        id="a", on={"event": "damage"}, do=[{"effect": "heal", "target": "actor", "amount": "1"}]
    )
    b = rule(
        id="b", on={"event": "heal"}, do=[{"effect": "damage", "target": "actor", "amount": "1"}]
    )
    (found,) = issues(campaign_data, rules_data, a, b)
    assert found.kind == "rule_cycle"
    assert sorted(found.rules) == ["a", "b"]
    assert found.path == "rules.0"


def test_a_stale_confirmation_says_so_and_which_rule_holds_it(campaign_data, rules_data):
    stale = rule(id="velha", cycle_ack={"cycle": ["velha"], "reason": "termina"})
    (found,) = issues(campaign_data, rules_data, stale)
    assert (found.kind, found.rules, found.path) == ("rule_ack_stale", ("velha",), "rules.0")


def test_a_rule_error_has_the_sentence_without_the_place_in_detail(campaign_data, rules_data):
    formula = rule(
        id="ruim", do=[{"effect": "damage", "target": "each_character", "amount": "XIS"}]
    )
    cites = rule(id="cita", on={"event": "check", "skill_id": "magia"})
    found = issues(campaign_data, rules_data, formula, cites)
    assert [i.detail for i in found] == [
        "fórmula usa 'XIS', que não é atributo nem recurso",
        "habilidade 'magia' não existe",
    ]
    assert all(i.kind == "general" and i.rules == () for i in found)


def test_an_error_outside_rules_has_the_message_as_detail(campaign_data, rules_data):
    twin = rule(id="gemea")
    (found,) = issues(campaign_data, rules_data, twin, twin)
    assert found.detail == found.message


def check_step(**fields) -> dict:
    return {
        "effect": "check",
        "target": "each_character",
        "skill": "lutar",
        "difficulty": "normal",
        **fields,
    }


def issue_paths(campaign_data, rules_data, *rules) -> dict[str, str]:
    rules_data["resources"] = [STRESS, SECRET]
    campaign_data["rules"] = list(rules)
    system = RuleSystem.model_validate(rules_data)
    found = campaign_issues(Campaign.model_validate(campaign_data), system)
    return {issue.path: issue.detail for issue in found}


def test_a_check_cites_a_skill_and_a_difficulty_that_exist(campaign_data, rules_data):
    bad = rule(do=[RAISE, check_step(skill="voar", difficulty="insana")])
    errors = campaign_errors(campaign_data, rules_data, bad)
    assert any("habilidade 'voar' não existe" in e for e in errors)
    assert any("dificuldade 'insana' não existe" in e for e in errors)


def test_who_tests_needs_a_trigger_that_affects_someone(campaign_data, rules_data):
    errors = campaign_errors(campaign_data, rules_data, rule(do=[check_step(target="actor")]))
    assert any("este gatilho não tem 'essa pessoa'" in e for e in errors)


def test_inside_a_check_the_one_who_tested_is_always_there(campaign_data, rules_data):
    hurt = {"effect": "damage", "target": "actor", "amount": "1d4"}
    assert campaign_errors(campaign_data, rules_data, rule(do=[check_step(on_fail=[hurt])])) == []


def test_an_error_inside_a_check_says_exactly_where_it_is(campaign_data, rules_data):
    hurt = {"effect": "damage", "target": "actor", "amount": "XYZ"}
    gone = {"effect": "reveal_fact", "fact_id": "sumiu"}
    bad = rule(do=[RAISE, check_step(on_pass=[gone], on_fail=[RAISE, hurt])])
    paths = issue_paths(campaign_data, rules_data, bad)
    assert "fato 'sumiu' não existe" in paths["rules.0.do.1.on_pass.0"]
    assert "'XYZ'" in paths["rules.0.do.1.on_fail.1"]


def test_a_hidden_resource_cannot_leak_through_a_branch(campaign_data, rules_data):
    leak = {"effect": "damage", "target": "actor", "amount": "SEGREDO"}
    errors = campaign_errors(campaign_data, rules_data, rule(do=[check_step(on_fail=[leak])]))
    assert any("que nem todos veem" in e for e in errors)


def test_the_cap_counts_the_effects_inside_the_branches():
    full = [RAISE] * (MAX_EFFECTS // 2)
    Rule.model_validate(rule(do=[check_step(on_pass=full, on_fail=full[1:])]))
    with pytest.raises(ValidationError, match=rf"teto é {MAX_EFFECTS}"):
        Rule.model_validate(rule(do=[check_step(on_pass=full, on_fail=full)]))


def test_a_check_does_not_fit_inside_another():
    with pytest.raises(ValidationError):
        Rule.model_validate(rule(do=[check_step(on_pass=[check_step()])]))


TURN = {"kind": "turn_at_least", "turn": 5}


def test_an_otherwise_without_conditions_would_never_run(campaign_data, rules_data):
    errors = campaign_errors(campaign_data, rules_data, rule(otherwise=[RAISE]))
    assert any("o “senão” nunca vai valer" in e for e in errors)
    fine = rule(when=[TURN], otherwise=[RAISE])
    assert campaign_errors(campaign_data, rules_data, fine) == []


def test_an_error_in_the_otherwise_says_exactly_where_it_is(campaign_data, rules_data):
    hurt = {"effect": "damage", "target": "each_character", "amount": "XYZ"}
    bad = rule(when=[TURN], otherwise=[RAISE, check_step(on_pass=[hurt])])
    paths = issue_paths(campaign_data, rules_data, bad)
    assert "'XYZ'" in paths["rules.0.otherwise.1.on_pass.0"]


def test_the_cap_counts_the_otherwise_too():
    with pytest.raises(ValidationError, match=rf"teto é {MAX_EFFECTS}"):
        Rule.model_validate(rule(do=[RAISE] * MAX_EFFECTS, when=[TURN], otherwise=[RAISE]))


def test_a_rule_saved_before_the_otherwise_is_the_same_rule():
    """O carimbo do sistema ignora valores padrão: uma mesa em andamento não acusa mudança."""
    old = rule(when=[TURN])
    assert "otherwise" not in Rule.model_validate(old).model_dump(exclude_defaults=True)


def test_a_system_rule_cannot_cite_the_campaign_inside_a_branch_or_the_otherwise(rules_data):
    reveal = {"effect": "reveal_fact", "fact_id": "segredo"}
    beat = {"effect": "complete_beat", "beat_id": "chegada"}
    cites = rule(when=[TURN], do=[check_step(on_pass=[reveal])], otherwise=[beat])
    assert system_errors(rules_data, cites) == [
        "regra 'r' (sistema): regra do sistema não pode citar o fato 'segredo', que é da campanha",
        "regra 'r' (sistema): regra do sistema não pode citar o marco 'chegada', que é da campanha",
    ]


def test_a_system_rule_has_its_check_and_its_formulas_verified(rules_data):
    hurt = {"effect": "damage", "target": "actor", "amount": "XYZ"}
    bad = rule(when=[TURN], otherwise=[check_step(skill="voar", on_fail=[hurt])])
    errors = system_errors(rules_data, bad)
    assert any("habilidade 'voar' não existe" in e for e in errors)
    assert any("'XYZ'" in e for e in errors)


def test_an_extension_may_test_with_the_skills_of_the_parent():
    tested = rule(id="cansaco", when=[TURN], do=[check_step(on_fail=[RAISE])], otherwise=[RAISE])
    child = {"id": "meu", "extends": "default", "resources": [STRESS], "rules": [tested]}
    extended = load_rules_extending(child, builtin_rules_dict)
    assert extended.rules == [Rule.model_validate(tested)]
    assert validate_rules(extended) == []


def test_an_extension_replaces_the_whole_rule_of_the_parent():
    old = rule(when=[TURN], do=[check_step(on_fail=[RAISE])], otherwise=[RAISE])
    parent = builtin_rules_dict("default") | {"resources": [STRESS], "rules": [old]}
    new = rule(do=[check_step(on_pass=[RAISE])])
    extended = load_rules_extending(
        {"id": "meu", "extends": "default", "rules": [new]}, lambda _id: parent
    )
    assert extended.rules == [Rule.model_validate(new)]


def test_a_campaign_with_tests_and_otherwise_reads_back_the_same(campaign_data):
    hurt = {"effect": "damage", "target": "actor", "amount": "1d4"}
    campaign_data["rules"] = [
        rule(
            when=[TURN], do=[check_step(on_pass=[RAISE], on_fail=[hurt])], otherwise=[check_step()]
        )
    ]
    campaign = Campaign.model_validate(campaign_data)
    assert Campaign.model_validate_json(campaign.model_dump_json()) == campaign
    assert campaign.model_dump(mode="json")["rules"][0]["do"][0]["on_fail"][0]["amount"] == "1d4"


MOOD = {"effect": "change_disposition", "target": "actor", "by": "1"}


def test_who_tested_has_no_mood_when_it_is_always_a_character(campaign_data, rules_data):
    errors = campaign_errors(campaign_data, rules_data, rule(do=[check_step(on_fail=[MOOD])]))
    assert any("personagem não tem humor" in e for e in errors)


def test_who_the_event_affected_can_be_an_npc_and_have_a_mood(campaign_data, rules_data):
    hurt = rule(on={"event": "damage"}, do=[check_step(target="actor", on_fail=[MOOD])])
    assert campaign_errors(campaign_data, rules_data, hurt) == []
