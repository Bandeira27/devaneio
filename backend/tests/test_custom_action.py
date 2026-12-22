"""Rodar uma ação própria: passos, teste com ramos, alvo escolhido, evento e o que recusa."""

import pytest

from devaneio.engine import EngineError, add_character, initial_state, move, use_action
from devaneio.rules import RuleSystem
from devaneio.schema import Action, Campaign

SEED = 7
MANA = {"id": "MANA", "name": "Mana", "max": 10, "default": 5}


def hurt(target="param", amount="2"):
    return {"effect": "damage", "target": target, "amount": amount}


def mana(by, target="actor"):
    return {"effect": "change_resource", "target": target, "resource": "MANA", "by": by}


def spell(*steps, **fields):
    base = {"id": "feitico", "name": "Lançar feitiço", "param": "npc", "steps": list(steps)}
    return Action.model_validate({**base, **fields})


@pytest.fixture
def world(campaign_data, rules_data):
    """Uma função que monta (campanha, sistema, estado com Aria) com a habilidade que sempre passa e a que nunca passa."""

    def build():
        rules_data["skills"] += [
            {"id": "sempre", "name": "Sempre", "formula": "50"},
            {"id": "nunca", "name": "Nunca", "formula": "0"},
        ]
        campaign_data["resources"] = [MANA]
        campaign = Campaign.model_validate(campaign_data)
        rules = RuleSystem.model_validate(rules_data)
        state = initial_state(campaign, rules, SEED)
        state = add_character(
            state,
            campaign,
            rules,
            character_id="aria",
            name="Aria",
            attributes={"FOR": 3, "AGI": 1},
        ).state
        return campaign, rules, state

    return build


def test_using_an_action_logs_it_first_and_leaves_the_input_untouched(world):
    campaign, rules, state = world()
    before = state.model_copy(deep=True)
    result = use_action(
        state, campaign, rules, spell(hurt()), character_id="aria", param_id="ferreiro"
    )
    assert state == before
    used = result.state.events[len(state.events)]
    assert used.kind == "action_used"
    assert used.text == "Aria usou Lançar feitiço em Bram."
    assert used.data == {
        "action_id": "feitico",
        "actor_kind": "character",
        "actor_id": "aria",
        "target_kind": "npc",
        "target_id": "ferreiro",
        "npc_locations": {"ferreiro": "vila"},
    }


def test_the_steps_run_in_order_on_the_chosen_target(world):
    campaign, rules, state = world()
    hp = state.npcs["ferreiro"].hp
    result = use_action(
        state, campaign, rules, spell(mana("-2"), hurt(amount="3")),
        character_id="aria", param_id="ferreiro",
    )  # fmt: skip
    assert result.state.characters["aria"].resources["MANA"] == 3
    assert result.state.npcs["ferreiro"].hp == hp - 3
    kinds = [e.kind for e in result.state.events[len(state.events) :]]
    assert kinds == ["action_used", "resource_changed", "damage"]
    assert result.text.splitlines()[0] == "Aria usou Lançar feitiço em Bram."
    assert len(result.text.splitlines()) == 3


def test_a_passed_check_runs_the_pass_steps_and_a_failed_one_the_fail_steps(world):
    campaign, rules, state = world()

    def cast(skill):
        check = {
            "effect": "check", "skill": skill, "difficulty": "normal",
            "on_pass": [hurt(amount="4")], "on_fail": [mana("-1")],
        }  # fmt: skip
        return use_action(
            state, campaign, rules, spell(check), character_id="aria", param_id="ferreiro"
        ).state

    passed, failed = cast("sempre"), cast("nunca")
    assert passed.npcs["ferreiro"].hp == state.npcs["ferreiro"].hp - 4
    assert passed.characters["aria"].resources["MANA"] == 5
    assert failed.npcs["ferreiro"].hp == state.npcs["ferreiro"].hp
    assert failed.characters["aria"].resources["MANA"] == 4
    assert passed.events[-2].kind == "check"
    assert failed.events[-2].kind == "check"


def test_the_check_is_the_actors_and_advances_the_dice(world):
    campaign, rules, state = world()
    check = {"effect": "check", "skill": "lutar", "difficulty": "normal"}
    result = use_action(state, campaign, rules, spell(check, param=None), character_id="aria")
    event = next(e for e in result.state.events if e.kind == "check")
    assert event.data["actor_id"] == "aria"
    assert result.state.rng_draws > state.rng_draws


def test_an_effect_that_does_not_apply_is_skipped_without_refusing_the_action(world):
    campaign, rules, state = world()
    full = use_action(
        state, campaign, rules, spell(mana("5", "actor"), param=None), character_id="aria"
    )  # fmt: skip
    again = use_action(
        full.state, campaign, rules, spell(mana("5", "actor"), param=None), character_id="aria"
    )  # fmt: skip
    assert again.state.characters["aria"].resources["MANA"] == 10
    assert [e.kind for e in again.state.events[len(full.state.events) :]] == ["action_used"]


def test_the_move_step_follows_the_connections_like_go(world):
    campaign, rules, state = world()
    walk = spell({"effect": "move", "to_location_id": "floresta"}, param=None)
    moved = use_action(state, campaign, rules, walk, character_id="aria").state
    assert moved.current_location_id == "floresta"
    far = spell({"effect": "move", "to_location_id": "ruinas"}, param=None)
    with pytest.raises(EngineError, match="não conecta"):
        use_action(state, campaign, rules, far, character_id="aria")


def test_a_move_step_without_a_place_goes_to_the_chosen_location(world):
    campaign, rules, state = world()
    walk = spell({"effect": "move"}, param="location")
    moved = use_action(
        state, campaign, rules, walk, character_id="aria", param_id="floresta"
    ).state  # fmt: skip
    assert moved.current_location_id == "floresta"


def test_a_failing_step_refuses_the_whole_action(world):
    campaign, rules, state = world()
    far = spell(mana("-2"), {"effect": "move", "to_location_id": "ruinas"}, param=None)
    with pytest.raises(EngineError):
        use_action(state, campaign, rules, far, character_id="aria")
    assert state.characters["aria"].resources["MANA"] == 5  # a entrada segue intacta


def test_the_chosen_target_must_match_what_the_action_asks(world):
    campaign, rules, state = world()
    with pytest.raises(EngineError, match="pede um alvo"):
        use_action(state, campaign, rules, spell(hurt()), character_id="aria")
    with pytest.raises(EngineError, match="não pede alvo"):
        use_action(
            state, campaign, rules, spell(mana("1"), param=None),
            character_id="aria", param_id="ferreiro",
        )  # fmt: skip
    with pytest.raises(EngineError, match="não está aqui"):
        use_action(
            state, campaign, rules, spell(hurt()), character_id="aria", param_id="fantasma"
        )  # fmt: skip


def test_an_npc_target_must_be_where_the_group_is(world):
    campaign, rules, state = world()
    with pytest.raises(EngineError, match="não está aqui"):
        use_action(
            state, campaign, rules, spell(hurt()), character_id="aria", param_id="sacerdote"
        )  # fmt: skip


def test_a_character_target_must_be_in_the_game(world):
    campaign, rules, state = world()
    heal = {"effect": "heal", "target": "param", "amount": "1"}
    with pytest.raises(EngineError, match="não existe"):
        use_action(
            state, campaign, rules, spell(heal, param="character"),
            character_id="aria", param_id="zed",
        )  # fmt: skip
    healed = use_action(
        state, campaign, rules, spell(heal, param="character"),
        character_id="aria", param_id="aria",
    )  # fmt: skip
    assert healed.state.events[-1].kind == "action_used"  # já estava cheia: o efeito foi pulado


def test_a_host_action_needs_no_character_and_says_so_in_the_log(world):
    campaign, rules, state = world()
    punish = spell(hurt("each_character", "1"), role="host", param=None)
    result = use_action(state, campaign, rules, punish)
    used = result.state.events[len(state.events)]
    assert used.text == "O anfitrião usou Lançar feitiço."
    assert used.data == {"action_id": "feitico"}
    assert result.state.characters["aria"].hp == state.characters["aria"].hp - 1


def test_the_actor_and_the_check_need_a_character(world):
    campaign, rules, state = world()
    with pytest.raises(EngineError, match="personagem"):
        use_action(state, campaign, rules, spell(mana("1"), param=None))
    host_check = spell(
        {"effect": "check", "skill": "sempre", "difficulty": "normal"}, role="host", param=None
    )
    with pytest.raises(EngineError, match="personagem"):
        use_action(state, campaign, rules, host_check)
    with pytest.raises(EngineError, match="não está no estado"):
        use_action(state, campaign, rules, spell(mana("1"), param=None), character_id="zed")


def survey(**fields):
    return spell(mana("-1"), param="location", **fields)


@pytest.mark.parametrize("place", ["vila", "floresta"], ids=["onde-esta", "ligado"])
def test_a_player_action_reaches_the_places_the_group_knows(world, place):
    campaign, rules, state = world()
    result = use_action(state, campaign, rules, survey(), character_id="aria", param_id=place)
    assert result.state.events[-1].kind == "resource_changed"


def test_a_place_already_visited_stays_within_reach(world):
    campaign, rules, state = world()
    for place in ("floresta", "ruinas"):
        state = move(state, campaign, to_location_id=place).state
    result = use_action(state, campaign, rules, survey(), character_id="aria", param_id="vila")
    assert result.state.events[-1].kind == "resource_changed"


def test_an_unknown_place_is_refused_like_one_that_does_not_exist(world):
    campaign, rules, state = world()
    messages = []
    for place in ("ruinas", "lua"):
        with pytest.raises(EngineError, match="não conhece") as refused:
            use_action(state, campaign, rules, survey(), character_id="aria", param_id=place)
        messages.append(str(refused.value).replace(place, "<id>"))
    assert messages[0] == messages[1]


def test_the_host_action_reaches_any_place(world):
    campaign, rules, state = world()
    ritual = spell(mana("-1", target="each_character"), param="location", role="host")
    result = use_action(state, campaign, rules, ritual, param_id="ruinas")
    assert result.state.events[-1].kind == "resource_changed"
