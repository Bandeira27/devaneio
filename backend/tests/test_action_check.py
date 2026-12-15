"""A conferência das ações próprias na carga: o que elas citam existe, o alvo bate e o papel combina."""

import pytest

from devaneio.rules import (
    RuleSystem,
    campaign_issues,
    validate_campaign_against_rules,
    validate_rules,
)
from devaneio.schema import Campaign

MANA = {"id": "MANA", "name": "Mana", "max": 10}


def spell(*steps, **fields):
    base = {"id": "feitico", "name": "Lançar feitiço", "steps": list(steps)}
    return {**base, **fields}


def hurt(target="actor", amount="1"):
    return {"effect": "damage", "target": target, "amount": amount}


def check(skill="lutar", difficulty="normal", on_pass=(), on_fail=()):
    return {
        "effect": "check", "skill": skill, "difficulty": difficulty,
        "on_pass": list(on_pass), "on_fail": list(on_fail),
    }  # fmt: skip


@pytest.fixture
def system_errors(rules_data):
    """Os erros de um sistema com as ações dadas."""

    def run(*actions):
        rules_data["resources"] = [MANA]
        rules_data["actions"] = list(actions)
        return validate_rules(RuleSystem.model_validate(rules_data))

    return run


@pytest.fixture
def campaign_errors(campaign_data, rules_data):
    """Os erros de uma campanha com as ações dadas (o sistema é o padrão, com Mana)."""

    def run(*actions):
        campaign_data["resources"] = [MANA]
        campaign_data["actions"] = list(actions)
        campaign = Campaign.model_validate(campaign_data)
        return validate_campaign_against_rules(campaign, RuleSystem.model_validate(rules_data))

    return run


def test_a_well_formed_action_has_no_errors(campaign_errors):
    ok = spell(
        check(on_pass=[hurt("param", "2d6")]),
        {"effect": "change_resource", "target": "actor", "resource": "MANA", "by": "-1"},
        param="npc",
    )
    assert campaign_errors(ok) == []


def test_a_check_cites_a_skill_and_a_difficulty_that_exist(campaign_errors):
    errors = campaign_errors(spell(check(skill="ninja", difficulty="absurda")))
    assert any("ação 'feitico'" in e and "habilidade 'ninja' não existe" in e for e in errors)
    assert any("dificuldade 'absurda' não existe" in e for e in errors)


def test_the_steps_inside_the_branches_are_checked_too(campaign_errors):
    inner = {"effect": "change_resource", "target": "actor", "resource": "RAIVA", "by": "1"}
    errors = campaign_errors(spell(check(on_fail=[inner])))
    assert any("recurso 'RAIVA' não existe" in e for e in errors)


def test_a_step_cites_what_the_campaign_has(campaign_errors):
    steps = [
        {"effect": "reveal_fact", "fact_id": "nada"},
        {"effect": "activate_beat", "beat_id": "nada"},
        {"effect": "move", "to_location_id": "nada"},
        {"effect": "damage", "target": "npc", "npc_id": "nada", "amount": "1"},
    ]
    errors = campaign_errors(spell(*steps))
    for word in ("fato 'nada'", "marco 'nada'", "local 'nada'", "npc 'nada'"):
        assert any(word in e and "não existe" in e for e in errors), word


def test_a_system_action_cannot_cite_what_only_the_campaign_has(system_errors):
    errors = system_errors(spell({"effect": "reveal_fact", "fact_id": "ferreiro-segredo"}))
    assert any("ação do sistema não pode citar o fato 'ferreiro-segredo'" in e for e in errors)


def test_a_formula_must_be_valid_and_use_known_names(system_errors):
    errors = system_errors(spell(hurt(amount="XYZ + 1")))
    assert any("ação 'feitico'" in e and "'XYZ'" in e for e in errors)


def test_the_chosen_target_is_only_used_when_the_action_asks_for_one(campaign_errors):
    errors = campaign_errors(spell(hurt("param")))
    assert any("alvo escolhido" in e and "não pede alvo" in e for e in errors)
    errors = campaign_errors(spell(hurt("param"), param="location"))
    assert any("um local não é alvo" in e for e in errors)


def test_what_the_chosen_target_cannot_receive_is_an_error(campaign_errors):
    item = {"effect": "give_item", "target": "param", "item": "pedra"}
    mood = {"effect": "change_disposition", "target": "param", "by": "1"}
    assert any("NPC não tem inventário" in e for e in campaign_errors(spell(item, param="npc")))
    assert any("não tem humor" in e for e in campaign_errors(spell(mood, param="character")))
    assert campaign_errors(spell(item, param="character")) == []


def test_a_move_without_a_place_needs_a_location_target(campaign_errors):
    errors = campaign_errors(spell({"effect": "move"}))
    assert any("local escolhido" in e and "não pede um local" in e for e in errors)
    assert campaign_errors(spell({"effect": "move"}, param="location")) == []


def test_a_host_action_has_no_actor_no_dice_and_no_llm(campaign_errors):
    errors = campaign_errors(spell(hurt("actor"), check(), role="host", llm=True))
    assert any("quem usa" in e for e in errors)
    assert any("teste de habilidade" in e and "anfitrião" in e for e in errors)
    assert any("mestre de IA" in e and "anfitrião" in e for e in errors)
    assert campaign_errors(spell(hurt("each_character"), role="host")) == []


def test_action_ids_are_unique_and_do_not_repeat_the_systems(rules_data, campaign_data):
    rules_data["actions"] = [spell(hurt())]
    assert validate_rules(RuleSystem.model_validate(rules_data)) == []
    campaign_data["actions"] = [spell(hurt()), spell(hurt(), id="outra"), spell(hurt(), id="outra")]
    campaign = Campaign.model_validate(campaign_data)
    errors = validate_campaign_against_rules(campaign, RuleSystem.model_validate(rules_data))
    assert any("actions" in e and "'outra'" in e for e in errors)
    assert any("'feitico'" in e and "uma ação do sistema" in e for e in errors)


def test_the_editor_gets_the_path_of_the_action_and_of_the_top_level_step(
    campaign_data, rules_data
):
    campaign_data["resources"] = [MANA]
    campaign_data["actions"] = [spell(hurt()), spell(hurt(), check(skill="ninja"), id="outra")]
    campaign = Campaign.model_validate(campaign_data)
    issues = campaign_issues(campaign, RuleSystem.model_validate(rules_data))
    found = [i for i in issues if "ninja" in i.message]
    assert [i.path for i in found] == ["actions.1.steps.1"]
    assert found[0].detail == "passo 2: habilidade 'ninja' não existe"
