"""O esquema das ações próprias: papel, alvo escolhido, passos e o teto de passos."""

import pytest
from pydantic import ValidationError

from devaneio.schema import MAX_ACTION_STEPS, Action


def action(**fields):
    base = {
        "id": "lancar-feitico",
        "name": "Lançar feitiço",
        "steps": [{"effect": "damage", "target": "actor", "amount": "1d4"}],
    }
    return Action.model_validate({**base, **fields})


def test_an_action_defaults_to_a_main_action_the_llm_cannot_propose():
    built = action()
    assert built.role == "action"
    assert built.llm is False
    assert built.param is None
    assert built.description == ""


def test_the_role_is_the_main_action_or_the_hosts():
    assert action(role="host").role == "host"
    with pytest.raises(ValidationError):
        action(role="player")


def test_the_chosen_target_is_an_npc_a_character_or_a_location():
    for kind in ("npc", "character", "location"):
        assert action(param=kind).param == kind
    with pytest.raises(ValidationError):
        action(param="item")


def test_a_check_step_branches_into_pass_and_fail_steps():
    built = action(
        steps=[
            {
                "effect": "check",
                "skill": "saber",
                "difficulty": "normal",
                "on_pass": [{"effect": "damage", "target": "param", "amount": "2d6"}],
                "on_fail": [
                    {"effect": "change_resource", "target": "actor", "resource": "MANA", "by": "-1"}
                ],
            }
        ],
        param="npc",
    )
    check = built.steps[0]
    assert check.effect == "check"
    assert check.on_pass[0].target == "param"
    assert check.on_fail[0].resource == "MANA"


def test_a_move_step_goes_to_a_place_or_to_the_chosen_one():
    fixed = action(steps=[{"effect": "move", "to_location_id": "floresta"}])
    chosen = action(steps=[{"effect": "move"}], param="location")
    assert fixed.steps[0].to_location_id == "floresta"
    assert chosen.steps[0].to_location_id is None


def test_a_check_cannot_hold_another_check():
    nested = {"effect": "check", "skill": "saber", "difficulty": "normal"}
    with pytest.raises(ValidationError):
        action(steps=[{**nested, "on_pass": [nested]}])


def test_an_action_needs_at_least_one_step():
    with pytest.raises(ValidationError):
        action(steps=[])


def test_the_steps_count_includes_the_ones_inside_the_branches():
    effect = {"effect": "damage", "target": "actor", "amount": "1"}
    check = {"effect": "check", "skill": "saber", "difficulty": "normal"}
    assert len(action(steps=[effect] * MAX_ACTION_STEPS).steps) == MAX_ACTION_STEPS
    with pytest.raises(ValidationError, match="passos"):
        action(steps=[effect] * (MAX_ACTION_STEPS + 1))
    with pytest.raises(ValidationError, match="passos"):
        action(steps=[{**check, "on_pass": [effect] * MAX_ACTION_STEPS}])


def test_an_unknown_field_is_refused():
    with pytest.raises(ValidationError):
        action(script="print(1)")
