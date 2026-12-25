"""A regra que testa uma habilidade: quem testa, o ramo de cada um e o que a cascata faz com isso."""

import pytest

from devaneio.engine import (
    MAX_EVENTS,
    MAX_STEPS,
    RuleBudget,
    add_character,
    apply_damage,
    apply_rules,
    initial_state,
    move,
)
from devaneio.rules import RuleSystem
from devaneio.schema import Campaign, GameState

SEED = 99
STRESS = {"id": "STRESS", "name": "Estresse", "max": 50}
SECRET = {"id": "SEGREDO", "name": "Segredo", "max": 5, "visible_to": "host"}
ON_MOVE = {"event": "move"}
# Dificuldades que decidem o teste sem depender do dado: ninguém falha numa, ninguém passa na outra.
SURE, HOPELESS = "certa", "impossivel"


def stress(by="1", target="actor"):
    return {"effect": "change_resource", "target": target, "resource": "STRESS", "by": by}


def check(difficulty, target="each_character", on_pass=(), on_fail=()):
    return {
        "effect": "check",
        "target": target,
        "skill": "lutar",
        "difficulty": difficulty,
        "on_pass": list(on_pass),
        "on_fail": list(on_fail),
    }


def rule(rule_id, on, *effects, **extra):
    return {"id": rule_id, "name": rule_id, "on": on, "do": list(effects), **extra}


@pytest.fixture
def world(campaign_data, rules_data):
    """Uma função que monta (campanha, sistema, estado com Aria e Zed) com as regras dadas."""

    def build(*campaign_rules, system_rules=(), fallen_can_act=False):
        rules_data["resources"] = [STRESS, SECRET]
        rules_data["rules"] = list(system_rules)
        rules_data["difficulties"] += [
            {"id": SURE, "name": "Certa", "value": -100},
            {"id": HOPELESS, "name": "Impossível", "value": 100},
        ]
        rules_data["combat"]["fallen_can_act"] = fallen_can_act
        campaign_data["rules"] = list(campaign_rules)
        campaign = Campaign.model_validate(campaign_data)
        rules = RuleSystem.model_validate(rules_data)
        state = initial_state(campaign, rules, SEED)
        for who in ("aria", "zed"):
            state = add_character(
                state, campaign, rules, character_id=who, name=who.capitalize()
            ).state
        return campaign, rules, state

    return build


def after_moving(campaign, rules, state):
    moved = move(state, campaign, to_location_id="floresta").state
    return apply_rules(moved, campaign, rules, since=len(state.events), budget=RuleBudget())


def after_hurting(campaign, rules, state, who, amount=1):
    hurt = apply_damage(
        state,
        campaign,
        target_kind="npc" if who in state.npcs else "character",
        target_id=who,
        amount=amount,
        source="queda",
    ).state
    return apply_rules(hurt, campaign, rules, since=len(state.events), budget=RuleBudget())


def levels(state: GameState) -> dict[str, int]:
    return {who: c.resources["STRESS"] for who, c in state.characters.items()}


def who_tested(state: GameState) -> list[str]:
    return [str(e.data["actor_id"]) for e in state.events if e.kind == "check"]


def test_who_fails_gets_the_fail_branch(world):
    campaign, rules, state = world(
        rule("cripta", ON_MOVE, check(HOPELESS, on_pass=[stress("9")], on_fail=[stress("2")]))
    )
    assert levels(after_moving(campaign, rules, state).state) == {"aria": 2, "zed": 2}


def test_who_passes_gets_the_pass_branch(world):
    campaign, rules, state = world(
        rule("cripta", ON_MOVE, check(SURE, on_pass=[stress("3")], on_fail=[stress("9")]))
    )
    assert levels(after_moving(campaign, rules, state).state) == {"aria": 3, "zed": 3}


def test_each_character_has_an_own_result(world):
    fail_only = check("normal", on_fail=[stress("1")])
    campaign, rules, state = world(rule("cripta", ON_MOVE, fail_only))
    found = set()
    for seed in range(20):  # com sementes bastantes, um passa e o outro falha nos dois sentidos
        seeded = state.model_copy(update={"rng_seed": seed})
        done = after_moving(campaign, rules, seeded).state
        outcomes = {
            str(e.data["actor_id"]): e.data["outcome"] in ("success", "critical_success")
            for e in done.events
            if e.kind == "check"
        }
        assert levels(done) == {who: 0 if passed else 1 for who, passed in outcomes.items()}
        found.add(tuple(outcomes.values()))
    assert {(True, False), (False, True)} <= found


def test_the_roll_is_logged_before_its_branch_and_one_tester_at_a_time(world):
    campaign, rules, state = world(rule("cripta", ON_MOVE, check(HOPELESS, on_fail=[stress()])))
    result = after_moving(campaign, rules, state)
    kinds = [e.kind for e in result.state.events[len(state.events) + 1 :]]
    assert kinds == ["check", "resource_changed", "check", "resource_changed"]
    assert who_tested(result.state) == ["aria", "zed"]
    assert [t.split(" testa ")[0] for t in result.texts[::2]] == ["Aria", "Zed"]


def test_the_input_stays_intact_and_the_same_seed_gives_the_same_log(world):
    campaign, rules, state = world(
        rule("cripta", ON_MOVE, check("normal", on_fail=[stress("1d4")]), stress("1d6"))
        | {"on": {"event": "damage"}}
    )
    before = state.model_dump_json()
    first = after_hurting(campaign, rules, state, "aria").state
    again = after_hurting(campaign, rules, state, "aria").state
    assert state.model_dump_json() == before
    assert first.model_dump_json() == again.model_dump_json()


def test_the_effects_after_a_check_still_talk_about_who_the_event_affected(world):
    campaign, rules, state = world(
        rule("dor", {"event": "damage"}, check(HOPELESS, on_fail=[stress("1")]), stress("5"))
    )
    done = after_hurting(campaign, rules, state, "zed").state
    assert levels(done) == {"aria": 1, "zed": 6}


def test_only_who_the_event_affected_tests(world):
    campaign, rules, state = world(
        rule("dor", {"event": "damage"}, check(HOPELESS, "actor", on_fail=[stress("2")]))
    )
    done = after_hurting(campaign, rules, state, "zed").state
    assert who_tested(done) == ["zed"]
    assert levels(done) == {"aria": 0, "zed": 2}


def test_an_npc_the_event_affected_tests_too(world):
    campaign, rules, state = world(
        rule(
            "dor",
            {"event": "damage"},
            check(HOPELESS, "actor", on_fail=[stress("2", "each_character")]),
        )
    )
    done = after_hurting(campaign, rules, state, "ferreiro").state
    assert who_tested(done) == ["ferreiro"]
    assert levels(done) == {"aria": 2, "zed": 2}


def test_a_fallen_npc_does_not_test(world):
    campaign, rules, state = world(
        rule("dor", {"event": "damage"}, check(HOPELESS, "actor", on_fail=[stress("2")]))
    )
    assert who_tested(after_hurting(campaign, rules, state, "ferreiro", 999).state) == []


def test_who_is_out_of_the_fight_does_not_test_and_the_rule_goes_on(world):
    campaign, rules, state = world(
        rule(
            "cripta",
            ON_MOVE,
            check(SURE, on_pass=[stress("1")], on_fail=[stress("1")]),
            stress("5", "each_character"),
        )
    )
    state.characters["aria"].hp = 0
    done = after_moving(campaign, rules, state).state
    assert who_tested(done) == ["zed"]
    assert levels(done) == {"aria": 5, "zed": 6}


def test_the_fallen_test_when_the_system_lets_them_act(world):
    campaign, rules, state = world(
        rule("cripta", ON_MOVE, check(SURE, on_pass=[stress()])), fallen_can_act=True
    )
    state.characters["aria"].hp = 0
    assert who_tested(after_moving(campaign, rules, state).state) == ["aria", "zed"]


def test_the_check_of_a_rule_fires_the_rules_about_checks(world):
    campaign, rules, state = world(
        rule("cripta", ON_MOVE, check(HOPELESS)),
        rule("vergonha", {"event": "check", "passed": False}, stress("4")),
    )
    assert levels(after_moving(campaign, rules, state).state) == {"aria": 4, "zed": 4}


def test_a_rule_that_fires_itself_ends(world):
    campaign, rules, state = world(
        rule("cripta", ON_MOVE, check(HOPELESS, on_fail=[stress()])),
        rule("eco", {"event": "check"}, check(HOPELESS, on_fail=[stress()])),
    )
    result = after_moving(campaign, rules, state)
    # A primeira regra testa os dois; o eco vale uma vez por quem testou, e cada vez testa os dois.
    assert levels(result.state) == {"aria": 3, "zed": 3}
    assert result.budget.limited is False


def test_the_event_cap_stops_in_the_middle_of_a_branch(world):
    noisy = [stress("1", "each_character"), stress("-1", "each_character")] * 7
    campaign, rules, state = world(
        rule("cripta", ON_MOVE, check(HOPELESS, on_fail=noisy)),
    )
    for n in range(12):
        state = add_character(state, campaign, rules, character_id=f"p{n}", name=f"P{n}").state
    result = after_moving(campaign, rules, state)
    assert result.budget.limited is True
    generated = len(result.state.events) - len(state.events)
    assert generated <= MAX_EVENTS + len(state.characters) + 2


def only_in(place):
    return [{"kind": "at_location", "location_id": place}]


def test_otherwise_runs_when_the_conditions_do_not_hold(world):
    campaign, rules, state = world(
        rule(
            "cripta",
            ON_MOVE,
            stress("9", "each_character"),
            when=only_in("ruinas"),
            otherwise=[stress("2", "each_character")],
        )
    )
    assert levels(after_moving(campaign, rules, state).state) == {"aria": 2, "zed": 2}


def test_otherwise_stays_quiet_when_the_conditions_hold(world):
    campaign, rules, state = world(
        rule(
            "cripta",
            ON_MOVE,
            stress("1", "each_character"),
            when=only_in("floresta"),
            otherwise=[stress("9", "each_character")],
        )
    )
    assert levels(after_moving(campaign, rules, state).state) == {"aria": 1, "zed": 1}


def test_otherwise_needs_the_event_to_match(world):
    campaign, rules, state = world(
        rule(
            "cripta",
            {"event": "move", "to_location_id": "ruinas"},
            stress("9", "each_character"),
            when=only_in("ruinas"),
            otherwise=[stress("9", "each_character")],
        )
    )
    result = after_moving(campaign, rules, state)
    assert levels(result.state) == {"aria": 0, "zed": 0}
    assert result.budget.steps == 0


def test_otherwise_can_ask_for_a_check(world):
    campaign, rules, state = world(
        rule(
            "cripta",
            ON_MOVE,
            stress("9", "each_character"),
            when=only_in("ruinas"),
            otherwise=[check(HOPELESS, on_fail=[stress("3")])],
        )
    )
    assert levels(after_moving(campaign, rules, state).state) == {"aria": 3, "zed": 3}


def calm(limit):
    return [{"kind": "resource_at_least", "who": "actor", "resource": "STRESS", "value": limit}]


def test_a_rule_spends_its_turn_on_the_otherwise(world):
    """O "senão" sobe o recurso e a mesma regra é chamada de novo, agora com a condição valendo: ela já teve a vez."""
    on_stress = {"event": "resource_changed", "resource": "STRESS"}
    campaign, rules, state = world(
        rule("susto", {"event": "damage"}, stress("1")),
        rule("espiral", on_stress, stress("10"), when=calm(2), otherwise=[stress("1")]),
    )
    done = after_hurting(campaign, rules, state, "aria").state
    assert levels(done) == {"aria": 2, "zed": 0}


def test_without_otherwise_a_rule_can_still_fire_later_in_the_cascade(world):
    on_stress = {"event": "resource_changed", "resource": "STRESS"}
    campaign, rules, state = world(
        rule("susto", {"event": "damage"}, stress("1"), stress("1")),
        rule("espiral", on_stress, stress("10"), when=calm(3)),
        rule("eco", on_stress, stress("1")),
    )
    done = after_hurting(campaign, rules, state, "aria").state
    assert levels(done) == {"aria": 13, "zed": 0}


def hurt(amount="999", target="each_character"):
    return {"effect": "damage", "target": target, "amount": amount}


def give(item, target="actor"):
    return {"effect": "give_item", "target": target, "item": item}


def test_who_falls_in_the_branch_of_another_does_not_test(world):
    campaign, rules, state = world(
        rule("cripta", ON_MOVE, check(HOPELESS, on_fail=[hurt(), give("marca")]))
    )
    done = after_moving(campaign, rules, state).state
    assert done.characters["zed"].hp == 0
    assert who_tested(done) == ["aria"]
    assert done.characters["zed"].inventory == []


def test_who_is_skipped_rolls_no_dice(world):
    campaign, rules, state = world(rule("cripta", ON_MOVE, check(SURE)))
    alone = state.model_copy(deep=True)
    alone.characters["aria"].hp = 0
    both = after_moving(campaign, rules, state).state.rng_draws - state.rng_draws
    one = after_moving(campaign, rules, alone).state.rng_draws - alone.rng_draws
    assert one > 0
    assert both == 2 * one


def test_a_character_the_event_felled_does_not_test(world):
    campaign, rules, state = world(
        rule("dor", {"event": "damage"}, check(HOPELESS, "actor", on_fail=[stress("2")]))
    )
    done = after_hurting(campaign, rules, state, "aria", 999).state
    assert who_tested(done) == []
    assert levels(done) == {"aria": 0, "zed": 0}


def test_a_system_rule_tests_and_has_an_otherwise(world):
    late = [{"kind": "turn_at_least", "turn": 50}]
    campaign, rules, state = world(
        system_rules=[
            rule("cripta", ON_MOVE, check(HOPELESS, on_fail=[stress("2")])),
            rule(
                "noite",
                ON_MOVE,
                stress("30"),
                when=late,
                otherwise=[check(SURE, on_pass=[stress("5")])],
            ),
        ]
    )
    assert levels(after_moving(campaign, rules, state).state) == {"aria": 7, "zed": 7}


def test_the_otherwise_is_decided_for_each_one_the_event_affected(world):
    campaign, rules, state = world(
        rule("queda", ON_MOVE, hurt("1")),
        rule("dor", {"event": "damage"}, give("coragem"), when=calm(1), otherwise=[give("medo")]),
    )
    state.characters["aria"].resources["STRESS"] = 1
    done = after_moving(campaign, rules, state).state
    assert done.characters["aria"].inventory == ["coragem"]
    assert done.characters["zed"].inventory == ["medo"]


def test_a_hidden_change_inside_a_branch_fires_no_rule(world):
    secret = {"effect": "change_resource", "target": "actor", "resource": "SEGREDO", "by": "1"}
    campaign, rules, state = world(
        rule("cripta", ON_MOVE, check(HOPELESS, on_fail=[secret])),
        rule(
            "olho",
            {"event": "resource_changed"},
            give("pista"),
            when=calm(1),
            otherwise=[give("aviso")],
        ),
    )
    done = after_moving(campaign, rules, state).state
    assert done.characters["aria"].resources["SEGREDO"] == 1
    assert done.characters["aria"].inventory == []


def test_a_visible_change_inside_a_branch_fires_the_rules_about_it(world):
    campaign, rules, state = world(
        rule("cripta", ON_MOVE, check(HOPELESS, on_fail=[stress()])),
        rule("olho", {"event": "resource_changed"}, give("pista")),
    )
    done = after_moving(campaign, rules, state).state
    assert done.characters["aria"].inventory == ["pista"]
    assert done.characters["zed"].inventory == ["pista"]


def test_the_event_cap_counts_the_tests_and_stops_at_the_first_event_over_it(world):
    campaign, rules, state = world(
        rule(
            "cripta", ON_MOVE, check(HOPELESS, on_fail=[stress()] * 14), give("x", "each_character")
        )
    )
    for n in range(20):
        state = add_character(state, campaign, rules, character_id=f"p{n}", name=f"P{n}").state
    result = after_moving(campaign, rules, state)
    generated = [e.kind for e in result.state.events[len(state.events) + 1 :]]
    assert result.budget.limited is True
    assert len(generated) == MAX_EVENTS + 2  # o evento que passou do teto e o aviso
    assert generated[-1] == "rule_limit"
    assert "item_gained" not in generated


def test_the_firing_cap_counts_what_the_branches_set_off(world):
    # O ramo de cada um dispara as 60 regras: 1 + 60 + 60 passa do teto na segunda pessoa.
    watchers = [rule(f"r{i}", {"event": "resource_changed"}, give("x")) for i in range(60)]
    campaign, rules, state = world(
        rule("cripta", ON_MOVE, check(HOPELESS, on_fail=[stress()])), *watchers
    )
    result = after_moving(campaign, rules, state)
    items = {who: len(c.inventory) for who, c in result.state.characters.items()}
    assert result.budget.limited is True
    assert items == {"aria": 60, "zed": MAX_STEPS - 61}
    assert result.state.events[-1].kind == "rule_limit"


def test_a_test_the_system_no_longer_has_is_skipped_and_the_rule_goes_on(world):
    gone = check("sumiu", on_pass=[stress("9")], on_fail=[stress("9")])
    campaign, rules, state = world(rule("cripta", ON_MOVE, gone, stress("2", "each_character")))
    done = after_moving(campaign, rules, state).state
    assert who_tested(done) == []
    assert levels(done) == {"aria": 2, "zed": 2}
