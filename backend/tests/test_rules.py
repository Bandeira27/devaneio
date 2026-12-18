import json

import pytest
from pydantic import ValidationError

from devaneio.engine import initial_state
from devaneio.rules import (
    RulesExtendsError,
    RulesIntegrityError,
    RuleSystem,
    builtin_rules_dict,
    load_builtin_rules,
    load_rules,
    load_rules_extending,
    merge_rules,
    validate_campaign_against_rules,
    validate_rules,
    validate_state_against_rules,
)
from devaneio.schema import Campaign, Character


def errors_of(data: dict) -> list[str]:
    return validate_rules(RuleSystem.model_validate(data))


def test_default_system_loads_and_is_coherent():
    rules = load_builtin_rules("default")
    assert rules.id == "default"
    assert validate_rules(rules) == []
    assert {a.id for a in rules.attributes} == {"FOR", "AGI", "MEN", "PRE"}


def test_unknown_builtin_system():
    with pytest.raises(ValueError, match="não encontrado"):
        load_builtin_rules("inexistente")


def test_json_roundtrip(rules):
    again = RuleSystem.model_validate_json(rules.model_dump_json())
    assert again == rules
    assert load_rules(rules.model_dump_json()) == rules


@pytest.mark.parametrize(
    "collection", ["attributes", "difficulties", "skills", "weapons", "modifiers"]
)
def test_duplicate_ids_are_reported(rules_data, collection):
    rules_data[collection].append(dict(rules_data[collection][0]))
    dup = rules_data[collection][0]["id"]
    assert any(f"{collection}: id duplicado '{dup}'" in e for e in errors_of(rules_data))


@pytest.mark.parametrize(
    ("mutate", "fragment"),
    [
        (
            lambda d: d["skills"][0].__setitem__("formula", "2d6 + SOR"),
            "skill 'lutar': fórmula usa 'SOR', que não é atributo nem recurso",
        ),
        (
            lambda d: d["weapons"][0].__setitem__("damage", "1d4 + XIS"),
            "weapon 'punhos': fórmula usa 'XIS', que não é atributo nem recurso",
        ),
        (
            lambda d: d.__setitem__("max_hp", "6 + VIG * 2"),
            "max_hp: fórmula usa 'VIG', que não é atributo nem recurso",
        ),
    ],
    ids=["skill", "weapon", "max_hp"],
)
def test_unknown_attribute_in_formula_is_reported(rules_data, mutate, fragment):
    mutate(rules_data)
    errors = errors_of(rules_data)
    assert len(errors) == 1
    assert fragment in errors[0]


def test_combat_references_must_exist(rules_data):
    rules_data["combat"] = {"attack_difficulty": "impossivel", "default_weapon": "canhao"}
    assert errors_of(rules_data) == [
        "combat.attack_difficulty 'impossivel' não existe",
        "combat.default_weapon 'canhao' não existe",
    ]


def test_npc_weapon_is_checked_against_rules(campaign_data, rules_data):
    campaign_data["npcs"][1]["weapon_id"] = "canhao"
    campaign = Campaign.model_validate(campaign_data)
    rules = RuleSystem.model_validate(rules_data)
    assert validate_campaign_against_rules(campaign, rules) == [
        "npc 'sacerdote': arma 'canhao' não existe no sistema"
    ]
    rules_data["combat"]["default_weapon"] = None
    campaign_data["npcs"][1]["weapon_id"] = None
    assert validate_campaign_against_rules(
        Campaign.model_validate(campaign_data), RuleSystem.model_validate(rules_data)
    ) == [
        "npc 'ferreiro' não tem arma e o sistema não define combat.default_weapon",
        "npc 'sacerdote' não tem arma e o sistema não define combat.default_weapon",
    ]


def test_rest_formula_is_checked(rules_data):
    rules_data["rest"]["heal"] = "1d6 + VIG"
    assert errors_of(rules_data) == ["rest.heal: fórmula usa 'VIG', que não é atributo nem recurso"]


def test_weapon_skill_must_exist(rules_data):
    rules_data["weapons"][0]["skill"] = "voar"
    assert errors_of(rules_data) == ["weapon 'punhos': habilidade 'voar' não existe"]


def test_syntax_error_in_formula_is_a_structural_error(rules_data):
    rules_data["skills"][0]["formula"] = "2d6 +"
    rules_data["max_hp"] = "6 / 0"
    with pytest.raises(ValidationError) as info:
        RuleSystem.model_validate(rules_data)
    messages = [e["msg"] for e in info.value.errors()]
    assert len(messages) == 2  # os dois erros reportados juntos
    assert all("fórmula inválida" in m for m in messages)


def test_attribute_default_must_be_within_range(rules_data):
    rules_data["attributes"][0]["default"] = 9
    with pytest.raises(ValidationError, match="fora do intervalo"):
        RuleSystem.model_validate(rules_data)


@pytest.mark.parametrize(("cf", "cs"), [(0, 5), (-5, 0), (3, 5), (-5, -1)])
def test_outcome_thresholds_must_bracket_zero(rules_data, cf, cs):
    rules_data["outcomes"] = {"critical_failure_margin": cf, "critical_success_margin": cs}
    with pytest.raises(ValidationError):
        RuleSystem.model_validate(rules_data)


@pytest.mark.parametrize("collection", ["attributes", "difficulties", "skills"])
def test_required_collections_cannot_be_empty(rules_data, collection):
    rules_data[collection] = []
    with pytest.raises(ValidationError):
        RuleSystem.model_validate(rules_data)


@pytest.mark.parametrize("bad", ["for", "Força", "1FOR", "FOR-2"])
def test_attribute_ids_are_uppercase_identifiers(rules_data, bad):
    rules_data["attributes"][0]["id"] = bad
    with pytest.raises(ValidationError):
        RuleSystem.model_validate(rules_data)


@pytest.mark.parametrize(
    "mutate",
    [
        lambda d: d.__setitem__("dice", "2d6"),
        lambda d: d["skills"][0].__setitem__("attribute", "FOR"),
    ],
    ids=["root", "skill"],
)
def test_unknown_fields_are_rejected(rules_data, mutate):
    mutate(rules_data)
    with pytest.raises(ValidationError) as info:
        RuleSystem.model_validate(rules_data)
    assert info.value.errors()[0]["type"] == "extra_forbidden"


def test_load_rules_raises_with_full_error_list(rules_data):
    rules_data["max_hp"] = "VIG"
    rules_data["weapons"].append(dict(rules_data["weapons"][0]))
    with pytest.raises(RulesIntegrityError) as info:
        load_rules(rules_data)
    assert len(info.value.errors) == 2


def _hero(**attributes) -> Character:
    return Character(id="aria", name="Aria", attributes=attributes, hp=10, max_hp=10)


def test_state_matching_rules_has_no_errors(campaign, rules):
    state = initial_state(campaign, rules, 1, [_hero(FOR=2, AGI=3, MEN=1, PRE=2)])
    assert validate_state_against_rules(state, rules, campaign) == []


def test_state_against_rules_reports_each_problem(campaign, rules):
    state = initial_state(campaign, rules, 1, [_hero(FOR=9, AGI=3, PRE=2, XIS=1)])
    errors = validate_state_against_rules(state, rules, campaign)
    assert errors == [
        "personagem 'aria' não tem o atributo 'MEN'",
        "personagem 'aria' tem atributo 'XIS', que não foi declarado",
        "personagem 'aria': FOR = 9 fora de [1, 5]",
    ]


def test_npc_attributes_in_state_are_checked_too(campaign, rules):
    state = initial_state(campaign, rules, 1)
    state.npcs["ferreiro"].attributes["FOR"] = 0
    assert validate_state_against_rules(state, rules, campaign) == [
        "npc 'ferreiro': FOR = 0 fora de [1, 5]"
    ]


def test_campaign_matching_rules_has_no_errors(campaign, rules):
    assert validate_campaign_against_rules(campaign, rules) == []


def test_campaign_against_rules_reports_each_problem(campaign_data, rules):
    campaign_data["rules_id"] = "outro"
    campaign_data["npcs"][1]["attributes"] = {
        "FOR": 7,
        "XIS": 1,
    }  # parcial é permitido, inválido não
    errors = validate_campaign_against_rules(Campaign.model_validate(campaign_data), rules)
    assert errors == [
        "campanha pede o sistema 'outro', mas o sistema é 'default'",
        "npc 'sacerdote' tem atributo 'XIS', que não foi declarado",
        "npc 'sacerdote': FOR = 7 fora de [1, 5]",
    ]


def test_fallen_can_act_comes_from_the_rules_data_and_defaults_to_false():
    data = load_builtin_rules("default").model_dump(mode="json")
    assert data["combat"]["fallen_can_act"] is False
    del data["combat"]["fallen_can_act"]  # o campo é opcional: um arquivo antigo continua válido
    assert RuleSystem.model_validate(data).combat.fallen_can_act is False
    data["combat"]["fallen_can_act"] = True
    assert RuleSystem.model_validate(data).combat.fallen_can_act is True


# --- extends ----------------------------------------------------------------------------


def extension(**fields):
    return {"id": "meu", "extends": "default", **fields}


def test_an_extension_adds_replaces_and_keeps_the_parent_order(rules_data):
    child = extension(
        name="Meu Sistema",
        skills=[
            {"id": "magia", "name": "Magia", "formula": "2d6 + MEN"},
            {"id": "lutar", "name": "Lutar", "formula": "2d6 + FOR + 1"},
        ],
        weapons=[{"id": "varinha", "name": "Varinha", "damage": "1d6 + MEN", "skill": "magia"}],
        combat={"default_weapon": "varinha"},
    )
    rules = load_rules_extending(child, builtin_rules_dict)
    parent_ids = [s["id"] for s in rules_data["skills"]]
    assert [s.id for s in rules.skills] == [*parent_ids, "magia"]
    assert next(s for s in rules.skills if s.id == "lutar").formula == "2d6 + FOR + 1"
    assert rules.id == "meu"
    assert rules.name == "Meu Sistema"
    assert rules.combat.default_weapon == "varinha"
    assert rules.combat.attack_difficulty == rules_data["combat"]["attack_difficulty"]
    assert rules.max_hp == rules_data["max_hp"]


def test_an_extension_with_nothing_else_is_the_parent_under_a_new_id(rules):
    child = load_rules_extending(extension(), builtin_rules_dict)
    assert child.model_dump() == rules.model_copy(update={"id": "meu"}).model_dump()


def test_an_explicit_null_clears_the_parent_default_weapon(rules):
    assert rules.combat.default_weapon is not None
    child = load_rules_extending(extension(combat={"default_weapon": None}), builtin_rules_dict)
    assert child.combat.default_weapon is None


def test_merge_does_not_mutate_its_inputs(rules_data):
    parent, child = (
        json.loads(json.dumps(rules_data)),
        {"skills": [{"id": "x", "name": "X", "formula": "1"}]},
    )
    before = json.loads(json.dumps(parent))
    merge_rules(parent, child)
    assert parent == before


def test_a_file_without_extends_is_a_plain_system(rules_data):
    assert load_rules_extending(json.dumps(rules_data), builtin_rules_dict).id == "default"


def test_extends_errors_are_clear(rules_data):
    with pytest.raises(RulesExtendsError, match="estender a si mesmo"):
        load_rules_extending({"id": "x", "extends": "x"}, builtin_rules_dict)
    with pytest.raises(RulesExtendsError, match="só um nível"):
        load_rules_extending(extension(), lambda _id: {**rules_data, "extends": "outro"})
    with pytest.raises(RulesExtendsError, match="repete o id"):
        load_rules_extending({"id": "default", "extends": "meu"}, lambda _id: rules_data)
    with pytest.raises(ValueError, match="não encontrado"):
        load_rules_extending(extension(extends="nada"), builtin_rules_dict)


def test_an_extension_with_a_broken_formula_or_unknown_field_is_rejected():
    with pytest.raises(ValidationError, match="fórmula inválida"):
        load_rules_extending(
            extension(skills=[{"id": "x", "name": "X", "formula": "2d6 +"}]), builtin_rules_dict
        )
    with pytest.raises(ValidationError, match="skils"):
        load_rules_extending(extension(skils=[]), builtin_rules_dict)


def test_the_merged_system_is_checked_like_any_other():
    child = extension(skills=[{"id": "magia", "name": "Magia", "formula": "2d6 + SORTE"}])
    with pytest.raises(RulesIntegrityError, match="usa 'SORTE', que não é atributo nem recurso"):
        load_rules_extending(child, builtin_rules_dict)


@pytest.mark.parametrize(
    "field", ["attributes", "outcomes", "skills", "max_hp", "attribute_budget"]
)
def test_a_null_in_an_extension_is_a_clear_error_not_a_crash(field):
    with pytest.raises(ValidationError, match=f"'{field}' não pode ser null"):
        load_rules_extending(extension(**{field: None}), builtin_rules_dict)


def test_a_repeated_id_in_the_extension_list_is_an_error():
    skills = [
        {"id": "magia", "name": "A", "formula": "2d6"},
        {"id": "magia", "name": "B", "formula": "2d6"},
    ]
    with pytest.raises(ValidationError, match=r"skills: id repetido 'magia' \(2 vezes\)"):
        load_rules_extending(extension(skills=skills), builtin_rules_dict)


def test_a_block_in_the_extension_changes_only_the_fields_it_declares(rules_data):
    child = extension(
        outcomes={"critical_failure_margin": -7},
        dispositions={"hostile_below": 3},
        rest={"heal": "1d4"},
        combat={"fallen_can_act": True},
    )
    rules = load_rules_extending(child, builtin_rules_dict)
    parent_outcomes = rules_data["outcomes"]
    assert rules.outcomes.critical_failure_margin == -7
    assert rules.outcomes.critical_success_margin == parent_outcomes["critical_success_margin"]
    assert rules.dispositions.hostile_below == 3
    assert rules.rest.heal == "1d4"
    assert rules.combat.fallen_can_act is True
    assert rules.combat.default_weapon == rules_data["combat"]["default_weapon"]
    assert rules.combat.attack_difficulty == rules_data["combat"]["attack_difficulty"]


def test_an_empty_list_in_the_extension_keeps_the_parent_items(rules_data):
    rules = load_rules_extending(extension(skills=[], weapons=[]), builtin_rules_dict)
    assert [s.id for s in rules.skills] == [s["id"] for s in rules_data["skills"]]
    assert [w.id for w in rules.weapons] == [w["id"] for w in rules_data["weapons"]]


def test_a_block_with_an_unknown_field_in_the_extension_is_rejected():
    with pytest.raises(ValidationError, match="armadura"):
        load_rules_extending(extension(combat={"armadura": 1}), builtin_rules_dict)


def test_merge_rules_drops_extends_and_creates_a_block_missing_in_the_parent():
    merged = merge_rules({"id": "p"}, {"extends": "p", "id": "f", "rest": {"heal": "1"}})
    assert merged == {"id": "f", "rest": {"heal": "1"}}


# --- recursos ---------------------------------------------------------------------------

STRESS = {"id": "STRESS", "name": "Estresse", "max": 10, "visible_to": "owner"}


def test_a_resource_everyone_sees_can_be_used_in_a_formula(rules_data):
    rules_data["resources"] = [{**STRESS, "visible_to": "all"}]
    rules_data["skills"][0]["formula"] = "2d6 + FOR - STRESS"
    assert errors_of(rules_data) == []


@pytest.mark.parametrize("visible_to", ["owner", "host"])
def test_a_resource_not_everyone_sees_is_refused_in_a_formula(rules_data, visible_to):
    rules_data["resources"] = [{**STRESS, "visible_to": visible_to}]
    rules_data["rest"]["heal"] = "1d6 + STRESS"
    assert errors_of(rules_data) == [
        "rest.heal: fórmula usa 'STRESS', que nem todos veem; o resultado o revelaria"
    ]


def test_a_resource_with_the_id_of_an_attribute_is_refused(rules_data):
    rules_data["resources"] = [{"id": "FOR", "name": "Força extra", "max": 3}]
    assert errors_of(rules_data) == ["resources: id 'FOR' é também um atributo"]


def test_a_repeated_resource_is_reported(rules_data):
    rules_data["resources"] = [STRESS, STRESS]
    assert errors_of(rules_data) == ["resources: id duplicado 'STRESS' (2 vezes)"]


@pytest.mark.parametrize(
    ("bad", "message"),
    [
        ({"default": 11}, r"default \(11\) fora do intervalo \[0, 10\]"),
        ({"min": 2}, r"default \(0\) fora do intervalo \[2, 10\]"),
        ({"id": "stress"}, r"resources\.0\.id"),  # minúsculas se confundem com dados
        ({"visible_to": "todos"}, r"resources\.0\.visible_to"),
    ],
)
def test_resource_fields_are_checked_on_load(rules_data, bad, message):
    rules_data["resources"] = [{**STRESS, **bad}]
    with pytest.raises(ValidationError, match=message):
        RuleSystem.model_validate(rules_data)


def test_an_extension_adds_resources(rules):
    child = extension(resources=[STRESS])
    extended = load_rules_extending(child, builtin_rules_dict)
    assert [r.id for r in extended.resources] == ["STRESS"]


def test_a_campaign_resource_cannot_repeat_a_system_attribute_or_resource(
    campaign_data, rules_data
):
    rules_data["resources"] = [STRESS]
    rules = RuleSystem.model_validate(rules_data)
    campaign_data["resources"] = [
        {"id": "FOR", "name": "Força", "max": 3},
        {"id": "STRESS", "name": "Estresse", "max": 5},
    ]
    errors = validate_campaign_against_rules(Campaign.model_validate(campaign_data), rules)
    assert errors == [
        "resources: id 'FOR' é também um atributo do sistema",
        "resources: id 'STRESS' é também um recurso do sistema",
    ]


def test_npc_resources_must_be_declared_and_within_limits(campaign_data, rules):
    campaign_data["resources"] = [{"id": "FE", "name": "Fé", "max": 5}]
    campaign_data["npcs"][1]["resources"] = {"FE": 9, "OURO": 1}
    errors = validate_campaign_against_rules(Campaign.model_validate(campaign_data), rules)
    assert errors == [
        "npc 'sacerdote' tem recurso 'OURO', que não foi declarado",
        "npc 'sacerdote': FE = 9 fora de [0, 5]",
    ]


def test_state_without_a_declared_resource_is_reported(campaign, rules_data):
    rules_data["resources"] = [STRESS]
    rules = RuleSystem.model_validate(rules_data)
    state = initial_state(campaign, rules, 1)
    state.npcs["ferreiro"].resources = {}
    assert validate_state_against_rules(state, rules, campaign) == [
        "npc 'ferreiro' não tem o recurso 'STRESS'"
    ]


def test_an_extension_replaces_a_parent_resource_by_id_and_keeps_the_others():
    parent = {
        **builtin_rules_dict("default"),
        "resources": [STRESS, {"id": "MANA", "name": "Mana", "max": 6}],
    }
    child = extension(resources=[{"id": "STRESS", "name": "Tensão", "max": 4}])
    extended = load_rules_extending(child, lambda _: parent)
    assert [r.id for r in extended.resources] == ["STRESS", "MANA"]
    assert extended.resources[0].name == "Tensão"
    assert extended.resources[0].max == 4
    assert extended.resources[0].visible_to == "all"  # o filho troca o recurso inteiro


def test_an_extension_resource_colliding_with_a_parent_attribute_is_refused():
    child = extension(resources=[{"id": "FOR", "name": "Força extra", "max": 3}])
    with pytest.raises(RulesIntegrityError, match=r"resources: id 'FOR' é também um atributo"):
        load_rules_extending(child, builtin_rules_dict)


def test_a_resource_named_like_an_attribute_is_refused(rules_data):
    rules_data["resources"] = [{"id": "FORCA_EXTRA", "name": " força ", "max": 3}]
    assert errors_of(rules_data) == [
        "nome 'Força' repetido em atributo 'FOR', recurso 'FORCA_EXTRA': "
        "a ficha e o mestre de IA não saberiam qual é qual"
    ]


def test_a_campaign_resource_named_like_a_system_one_is_refused(campaign_data, rules_data):
    rules_data["resources"] = [{"id": "STRESS", "name": "Estresse", "max": 10}]
    rules = RuleSystem.model_validate(rules_data)
    campaign_data["resources"] = [
        {"id": "PANICO", "name": "ESTRESSE", "max": 5},
        {"id": "FE", "name": "Fé", "max": 5},
        {"id": "CRENCA", "name": "fé", "max": 5},
    ]
    errors = validate_campaign_against_rules(Campaign.model_validate(campaign_data), rules)
    assert errors == [
        "nome 'Estresse' repetido em recurso 'STRESS', recurso 'PANICO': "
        "a ficha e o mestre de IA não saberiam qual é qual",
        "nome 'Fé' repetido em recurso 'FE', recurso 'CRENCA': "
        "a ficha e o mestre de IA não saberiam qual é qual",
    ]


def test_a_name_clash_only_in_the_system_is_not_repeated_by_the_campaign_check(
    campaign, rules_data
):
    rules_data["resources"] = [{"id": "VIGOR", "name": "Força", "max": 3}]
    rules = RuleSystem.model_validate(rules_data)
    assert validate_rules(rules) == [
        "nome 'Força' repetido em atributo 'FOR', recurso 'VIGOR': "
        "a ficha e o mestre de IA não saberiam qual é qual"
    ]
    assert validate_campaign_against_rules(campaign, rules) == []


def test_two_attributes_with_the_same_name_are_refused(rules_data):
    rules_data["attributes"][1]["name"] = "FORÇA"
    assert errors_of(rules_data) == [
        "nome 'Força' repetido em atributo 'FOR', atributo 'AGI': "
        "a ficha e o mestre de IA não saberiam qual é qual"
    ]


def test_spaces_inside_a_name_do_not_tell_it_apart(rules_data):
    rules_data["resources"] = [
        {"id": "PONTOS_FE", "name": "Pontos de Fé", "max": 3},
        {"id": "FE", "name": "pontos  de\tfé", "max": 3},
    ]
    assert errors_of(rules_data) == [
        "nome 'Pontos de Fé' repetido em recurso 'PONTOS_FE', recurso 'FE': "
        "a ficha e o mestre de IA não saberiam qual é qual"
    ]


def test_different_names_are_not_a_repetition(rules_data):
    rules_data["resources"] = [{"id": "FORCA_EXTRA", "name": "Força extra", "max": 3}]
    assert errors_of(rules_data) == []


def test_a_repeated_attribute_id_is_not_also_reported_as_a_repeated_name(rules_data):
    rules_data["attributes"].append(dict(rules_data["attributes"][0]))
    assert errors_of(rules_data) == ["attributes: id duplicado 'FOR' (2 vezes)"]


def test_a_resource_with_the_id_and_name_of_an_attribute_has_only_the_id_error(rules_data):
    rules_data["resources"] = [{"id": "FOR", "name": "Força", "max": 3}]
    assert errors_of(rules_data) == ["resources: id 'FOR' é também um atributo"]


def test_an_extension_resource_named_like_a_parent_attribute_is_refused():
    child = extension(resources=[{"id": "AGILIDADE", "name": "agilidade", "max": 3}])
    with pytest.raises(RulesIntegrityError) as raised:
        load_rules_extending(child, builtin_rules_dict)
    assert raised.value.errors == [
        "nome 'Agilidade' repetido em atributo 'AGI', recurso 'AGILIDADE': "
        "a ficha e o mestre de IA não saberiam qual é qual"
    ]


def test_a_campaign_resource_named_like_a_system_attribute_is_refused(campaign_data, rules):
    campaign_data["resources"] = [{"id": "MENTE", "name": "MENTE", "max": 5}]
    errors = validate_campaign_against_rules(Campaign.model_validate(campaign_data), rules)
    assert errors == [
        "nome 'Mente' repetido em atributo 'MEN', recurso 'MENTE': "
        "a ficha e o mestre de IA não saberiam qual é qual"
    ]


def test_a_campaign_resource_joining_a_system_clash_reports_the_whole_group(
    campaign_data, rules_data
):
    rules_data["resources"] = [{"id": "VIGOR", "name": "Força", "max": 3}]
    rules = RuleSystem.model_validate(rules_data)
    campaign_data["resources"] = [{"id": "POTENCIA", "name": "força", "max": 5}]
    errors = validate_campaign_against_rules(Campaign.model_validate(campaign_data), rules)
    assert errors == [
        "nome 'Força' repetido em atributo 'FOR', recurso 'VIGOR', recurso 'POTENCIA': "
        "a ficha e o mestre de IA não saberiam qual é qual"
    ]


def test_the_load_check_sees_names_inside_functions_and_ifs(rules_data):
    rules_data["resources"] = [
        {"id": "STRESS", "name": "Estresse", "max": 10, "visible_to": "owner"},
    ]
    rules_data["skills"][0]["formula"] = "2d6 + max(FOR, if XIS > 1 then AGI else STRESS)"
    assert errors_of(rules_data) == [
        "skill 'lutar': fórmula usa 'XIS', que não é atributo nem recurso",
        "skill 'lutar': fórmula usa 'STRESS', que nem todos veem; o resultado o revelaria",
    ]


def test_a_formula_with_the_new_constructions_loads(rules_data):
    rules_data["skills"][0]["formula"] = "2d6 + clamp(FOR / 2, 0, 3)"
    rules_data["max_hp"] = "if FOR >= 4 then 12 else 6 + FOR * 2"
    assert errors_of(rules_data) == []


def test_resource_conditions_must_name_a_resource_everyone_sees(campaign_data, rules_data):
    rules_data["resources"] = [
        {"id": "STRESS", "name": "Estresse", "max": 10, "visible_to": "owner"}
    ]
    campaign_data["resources"] = [{"id": "FE", "name": "Fé", "max": 5}]
    campaign_data["beats"][0]["activate_when"] = [
        {"kind": "resource_at_least", "who": "any_character", "resource": "FE", "value": 2},
        {
            "kind": "not",
            "condition": {
                "kind": "any",
                "of": [
                    {
                        "kind": "resource_at_most",
                        "who": "every_character",
                        "resource": "STRESS",
                        "value": 9,
                    },
                    {
                        "kind": "resource_at_most",
                        "who": "npc",
                        "npc_id": "ferreiro",
                        "resource": "OURO",
                        "value": 1,
                    },
                ],
            },
        },
    ]
    rules = RuleSystem.model_validate(rules_data)
    assert validate_campaign_against_rules(Campaign.model_validate(campaign_data), rules) == [
        "marco 'chegada', activate_when: recurso 'STRESS' nem todos veem; o marco ou o fato o revelaria",
        "marco 'chegada', activate_when: recurso 'OURO' não existe",
    ]


def test_an_extension_can_set_the_attribute_budget_and_the_child_wins():
    rules = load_rules_extending(extension(attribute_budget=10), builtin_rules_dict)
    assert rules.attribute_budget == 10
    assert load_rules_extending(extension(), builtin_rules_dict).attribute_budget == 8


@pytest.mark.parametrize("budget", [3, 21])
def test_a_budget_nobody_can_reach_is_refused_when_the_system_loads(rules_data, budget):
    # 4 atributos de 1 a 5: só de 4 a 20 pontos são possíveis
    with pytest.raises(RulesIntegrityError, match=r"attribute_budget.*entre 4 e 20"):
        load_rules({**rules_data, "attribute_budget": budget})


@pytest.mark.parametrize("budget", [4, 20, None])
def test_the_edges_of_the_budget_are_reachable_and_none_means_no_limit(rules_data, budget):
    assert load_rules({**rules_data, "attribute_budget": budget}).attribute_budget == budget
