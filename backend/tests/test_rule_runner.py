"""O interpretador das regras: gatilhos, condições, efeitos, ordem, uma vez por origem e a trava."""

import pytest

from devaneio.engine import (
    MAX_EVENTS,
    MAX_STEPS,
    RuleBudget,
    add_character,
    apply_damage,
    apply_rules,
    change_resource,
    give_item,
    initial_state,
    move,
    npc_check,
    resolve_check,
    reveal_fact,
)
from devaneio.rules import RuleSystem
from devaneio.schema import BeatStatus, Campaign, Event, GameState

SEED = 99
STRESS = {"id": "STRESS", "name": "Estresse", "max": 10}
SECRET = {"id": "SEGREDO", "name": "Segredo", "max": 5, "visible_to": "host"}


def raise_(target="each_character", by="1", resource="STRESS", **extra):
    return {"effect": "change_resource", "target": target, "resource": resource, "by": by, **extra}


def rule(rule_id, on, *effects, when=()):
    return {"id": rule_id, "name": rule_id, "on": on, "when": list(when), "do": list(effects)}


@pytest.fixture
def world(campaign_data, rules_data):
    """Uma função que monta (campanha, sistema, estado com Aria e Zed) com as regras dadas."""

    def build(*campaign_rules, system_rules=()):
        rules_data["resources"] = [STRESS, SECRET]
        rules_data["rules"] = list(system_rules)
        campaign_data["rules"] = list(campaign_rules)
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
        state = add_character(state, campaign, rules, character_id="zed", name="Zed").state
        return campaign, rules, state

    return build


def run(campaign, rules, state, since):
    result = apply_rules(state, campaign, rules, since=since, budget=RuleBudget())
    return result, result.budget


def go(campaign, state, place):
    return move(state, campaign, to_location_id=place).state


def stress(state: GameState, who: str) -> int:
    return state.characters[who].resources["STRESS"]


def test_a_matching_rule_applies_its_effect_and_the_input_stays_intact(world):
    campaign, rules, state = world(
        rule("medo", {"event": "move", "to_location_id": "floresta"}, raise_())
    )
    moved = go(campaign, state, "floresta")
    result, budget = run(campaign, rules, moved, len(state.events))
    assert stress(moved, "aria") == 0
    assert stress(result.state, "aria") == 1
    assert stress(result.state, "zed") == 1
    assert result.texts == ("Estresse de Aria: 0 → 1 (+1)", "Estresse de Zed: 0 → 1 (+1)")
    assert budget.steps == 1


def test_a_filter_that_does_not_match_does_nothing(world):
    campaign, rules, state = world(
        rule("medo", {"event": "move", "to_location_id": "ruinas"}, raise_())
    )
    moved = go(campaign, state, "floresta")
    result, _ = run(campaign, rules, moved, len(state.events))
    assert result.state is moved
    assert result.texts == ()


def test_conditions_gate_the_rule_and_actor_is_who_the_event_affects(world):
    estafa = rule(
        "estafa",
        {"event": "resource_changed", "resource": "STRESS", "direction": "up"},
        raise_(target="actor", by="-5"),
        {"effect": "damage", "target": "actor", "amount": "1"},
        when=[{"kind": "resource_at_least", "who": "actor", "resource": "STRESS", "value": 10}],
    )
    campaign, rules, state = world(estafa)
    calm = change_resource(
        state,
        campaign,
        rules,
        target_kind="character",
        target_id="aria",
        resource_id="STRESS",
        by=3,
    ).state
    result, _ = run(campaign, rules, calm, len(state.events))
    assert result.state is calm  # 3 não chega a 10
    tense = change_resource(
        state,
        campaign,
        rules,
        target_kind="character",
        target_id="aria",
        resource_id="STRESS",
        by=10,
    ).state
    result, budget = run(campaign, rules, tense, len(state.events))
    assert stress(result.state, "aria") == 5
    assert result.state.characters["aria"].hp == tense.characters["aria"].hp - 1
    assert stress(result.state, "zed") == 0
    assert (
        budget.steps == 1
    )  # a descida dispara de novo o evento, mas a regra já disparou por esta origem


def test_a_rule_fires_once_per_origin_even_in_a_cycle(world):
    loop = rule("laco", {"event": "resource_changed", "resource": "STRESS"}, raise_(target="actor"))
    campaign, rules, state = world(loop)
    start = change_resource(
        state,
        campaign,
        rules,
        target_kind="character",
        target_id="aria",
        resource_id="STRESS",
        by=1,
    ).state
    result, budget = run(campaign, rules, start, len(state.events))
    assert stress(result.state, "aria") == 2
    assert budget.steps == 1


def test_system_rules_run_before_campaign_rules(world):
    system = rule(
        "sistema",
        {"event": "move"},
        {"effect": "give_item", "target": "each_character", "item": "mapa"},
    )
    campaign_rule = rule(
        "campanha",
        {"event": "move"},
        {"effect": "take_item", "target": "each_character", "item": "mapa"},
    )
    campaign, rules, state = world(campaign_rule, system_rules=[system])
    moved = go(campaign, state, "floresta")
    result, _ = run(campaign, rules, moved, len(state.events))
    kinds = [e.kind for e in result.state.events[len(moved.events) :]]
    assert kinds == ["item_gained", "item_gained", "item_lost", "item_lost"]
    assert result.state.characters["aria"].inventory == []


def test_formulas_use_each_targets_numbers_and_the_state_rng(world):
    campaign, rules, state = world(rule("forca", {"event": "move"}, raise_(by="FOR")))
    moved = go(campaign, state, "floresta")
    result, _ = run(campaign, rules, moved, len(state.events))
    assert stress(result.state, "aria") == 3  # FOR 3
    assert stress(result.state, "zed") == 2  # FOR 2 (padrão)
    assert result.state.rng_draws == moved.rng_draws
    campaign, rules, state = world(rule("sorte", {"event": "move"}, raise_(by="1d4")))
    moved = go(campaign, state, "floresta")
    result, _ = run(campaign, rules, moved, len(state.events))
    assert result.state.rng_draws == moved.rng_draws + 2  # um dado por personagem
    again, _ = run(campaign, rules, moved, len(state.events))
    assert again.state == result.state  # reprodutível


def test_a_private_resource_change_fires_no_rule(world):
    watcher = rule(
        "olho",
        {"event": "resource_changed"},
        {"effect": "give_item", "target": "actor", "item": "pista"},
    )
    campaign, rules, state = world(watcher)
    secret = change_resource(
        state,
        campaign,
        rules,
        target_kind="character",
        target_id="aria",
        resource_id="SEGREDO",
        by=1,
    ).state
    result, _ = run(campaign, rules, secret, len(state.events))
    assert result.state is secret


def test_effects_that_do_not_apply_are_skipped_without_stopping_the_rule(world):
    mixed = rule(
        "misto",
        {"event": "move"},
        {"effect": "heal", "target": "each_character", "amount": "2"},  # todos com hp cheio: pula
        {"effect": "give_item", "target": "npcs_here", "item": "x"},  # NPC não tem inventário: pula
        {"effect": "reveal_fact", "fact_id": "ferreiro-segredo"},
        {"effect": "reveal_fact", "fact_id": "ferreiro-segredo"},  # já revelado: pula
        raise_(),
    )
    campaign, rules, state = world(mixed)
    moved = go(campaign, state, "floresta")
    result, _ = run(campaign, rules, moved, len(state.events))
    kinds = [e.kind for e in result.state.events[len(moved.events) :]]
    assert kinds == ["reveal", "resource_changed", "resource_changed"]


def test_npc_targets_and_disposition(world):
    calm = rule(
        "calma",
        {"event": "move", "to_location_id": "floresta"},
        {"effect": "change_disposition", "target": "npc", "npc_id": "ferreiro", "by": "2"},
        {
            "effect": "change_disposition",
            "target": "each_character",
            "by": "2",
        },  # personagem não tem disposição
        raise_(target="npc", npc_id="sacerdote"),
    )
    campaign, rules, state = world(calm)
    moved = go(campaign, state, "floresta")
    result, _ = run(campaign, rules, moved, len(state.events))
    assert result.state.npcs["ferreiro"].disposition == moved.npcs["ferreiro"].disposition + 2
    assert result.state.npcs["sacerdote"].resources["STRESS"] == 1


def test_checks_trigger_by_skill_and_pass(world):
    praise = rule(
        "elogio",
        {"event": "check", "skill_id": "lutar", "passed": True},
        {"effect": "give_item", "target": "actor", "item": "medalha"},
    )
    campaign, rules, state = world(praise)
    seen = set()
    for _ in range(30):  # roda testes até sair um sucesso e uma falha
        checked = resolve_check(
            state, rules, character_id="aria", skill_id="lutar", difficulty_id="normal"
        ).state
        result, _ = run(campaign, rules, checked, len(state.events))
        passed = checked.events[-1].data["outcome"] in ("success", "critical_success")
        assert ("medalha" in result.state.characters["aria"].inventory) is passed
        seen.add(passed)
        state = checked
    assert seen == {True, False}  # a semente deu os dois casos; senão o filtro não foi provado


def test_the_safety_lock_stops_a_long_cascade_and_tells_the_host(world):
    many = [
        rule(
            f"r{i}",
            {"event": "move"},
            {"effect": "give_item", "target": "each_character", "item": "x"},
        )
        for i in range(MAX_STEPS + 5)
    ]
    campaign, rules, state = world(*many)
    moved = go(campaign, state, "floresta")
    result, budget = run(campaign, rules, moved, len(state.events))
    assert budget.limited
    assert budget.steps == MAX_STEPS + 1
    last = result.state.events[-1]
    assert last.kind == "rule_limit"
    assert last.data == {"rule_id": f"r{MAX_STEPS}"}
    assert result.texts[-1].startswith(f"As regras pararam aqui: passaram de {MAX_STEPS} disparos")
    spent = apply_rules(result.state, campaign, rules, since=len(state.events), budget=budget)
    assert spent.state is result.state  # orçamento esgotado: nada mais roda nesta ação


def test_the_safety_lock_also_stops_too_many_generated_events(world):
    # 8 regras de 16 efeitos em 2 personagens: 32 eventos cada; a 7ª passa de MAX_EVENTS no meio.
    many = [
        rule(
            f"r{i}",
            {"event": "move"},
            *[{"effect": "give_item", "target": "each_character", "item": "x"}] * 16,
        )
        for i in range(8)
    ]
    campaign, rules, state = world(*many)
    moved = go(campaign, state, "floresta")
    result, budget = run(campaign, rules, moved, len(state.events))
    assert budget.limited
    assert budget.steps == 7
    generated = [e.kind for e in result.state.events[len(moved.events) :]]
    assert generated.count("item_gained") == MAX_EVENTS + 2  # para no efeito que passou
    assert generated[-1] == "rule_limit"
    assert result.state.events[-1].data["rule_id"] == "r6"


def test_the_budget_carries_what_the_action_already_spent(world):
    campaign, rules, state = world(rule("medo", {"event": "move"}, raise_()))
    moved = go(campaign, state, "floresta")
    spent = RuleBudget(steps=MAX_STEPS)
    result = apply_rules(moved, campaign, rules, since=len(state.events), budget=spent)
    assert result.budget.limited
    assert result.state.events[-1].kind == "rule_limit"
    assert stress(result.state, "aria") == 0


def test_the_budget_given_is_not_changed(world):
    campaign, rules, state = world(rule("medo", {"event": "move"}, raise_()))
    moved = go(campaign, state, "floresta")
    budget = RuleBudget()
    result = apply_rules(moved, campaign, rules, since=len(state.events), budget=budget)
    assert budget == RuleBudget()
    assert result.budget.steps == 1


def test_reveal_and_item_triggers_filter_by_id(world):
    on_fact = rule(
        "segredo",
        {"event": "reveal", "fact_id": "ferreiro-segredo"},
        {"effect": "give_item", "target": "each_character", "item": "pista"},
    )
    on_torch = rule("tocha", {"event": "item_gained", "item": "tocha"}, raise_(target="actor"))
    campaign, rules, state = world(on_fact, on_torch)
    other = reveal_fact(state, campaign, fact_id="sacerdote-segredo").state
    result, _ = run(campaign, rules, other, len(state.events))
    assert result.state is other
    rope = give_item(state, character_id="aria", item="corda").state
    result, _ = run(campaign, rules, rope, len(state.events))
    assert result.state is rope
    fact = reveal_fact(state, campaign, fact_id="ferreiro-segredo").state
    result, _ = run(campaign, rules, fact, len(state.events))
    assert result.state.characters["zed"].inventory.count("pista") == 1
    torch = give_item(state, character_id="aria", item="tocha").state
    result, _ = run(campaign, rules, torch, len(state.events))
    assert stress(result.state, "aria") == 1
    assert stress(result.state, "zed") == 0


def test_direction_down_fires_only_when_the_resource_drops(world):
    relief = rule(
        "alivio",
        {"event": "resource_changed", "resource": "STRESS", "direction": "down"},
        {"effect": "give_item", "target": "actor", "item": "alivio"},
    )
    campaign, rules, state = world(relief)

    def change(s, by):
        return change_resource(
            s,
            campaign,
            rules,
            target_kind="character",
            target_id="aria",
            resource_id="STRESS",
            by=by,
        ).state

    up = change(state, 3)
    result, _ = run(campaign, rules, up, len(state.events))
    assert result.state is up
    down = change(up, -1)
    result, _ = run(campaign, rules, down, len(up.events))
    assert result.state.characters["aria"].inventory == ["alivio"]


def test_damage_heal_and_set_resource_by_rule(world):
    hard = rule(
        "dureza",
        {"event": "move"},
        {"effect": "damage", "target": "each_character", "amount": "3", "source": "frio"},
        {"effect": "heal", "target": "each_character", "amount": "1"},
        {"effect": "set_resource", "target": "each_character", "resource": "STRESS", "to": "99"},
    )
    campaign, rules, state = world(hard)
    moved = go(campaign, state, "floresta")
    result, _ = run(campaign, rules, moved, len(state.events))
    aria = result.state.characters["aria"]
    assert aria.hp == moved.characters["aria"].hp - 2
    assert stress(result.state, "aria") == 10  # 99 fica no máximo do recurso
    kinds = [e.kind for e in result.state.events[len(moved.events) :]]
    assert kinds == ["damage", "damage", "heal", "heal", "resource_changed", "resource_changed"]
    assert result.state.events[len(moved.events)].data["source"] == "frio"


def test_set_resource_below_the_minimum_stays_at_the_minimum(world):
    calm = rule(
        "calma",
        {"event": "move"},
        {"effect": "set_resource", "target": "each_character", "resource": "STRESS", "to": "-5"},
    )
    campaign, rules, state = world(calm)
    tense = change_resource(
        state,
        campaign,
        rules,
        target_kind="character",
        target_id="aria",
        resource_id="STRESS",
        by=4,
    ).state
    moved = go(campaign, tense, "floresta")
    result, _ = run(campaign, rules, moved, len(tense.events))
    assert stress(result.state, "aria") == 0
    assert result.texts == ("Estresse de Aria: 4 → 0 (-4)",)  # Zed já está no 0: pula


def test_damage_of_zero_or_less_is_skipped(world):
    soft = rule(
        "brando",
        {"event": "move"},
        {"effect": "damage", "target": "each_character", "amount": "FOR - 3"},
    )
    campaign, rules, state = world(soft)
    moved = go(campaign, state, "floresta")
    result, _ = run(campaign, rules, moved, len(state.events))
    assert result.state == moved  # Aria fica em 0 e Zed em -1: nenhum dano positivo
    assert result.texts == ()


def test_beat_effects_move_the_beats(world):
    plot = rule(
        "trama",
        {"event": "move"},
        {"effect": "activate_beat", "beat_id": "chegada"},
        {"effect": "complete_beat", "beat_id": "chegada"},
        {"effect": "activate_beat", "beat_id": "pista"},
        {"effect": "fail_beat", "beat_id": "pista"},
        {"effect": "complete_beat", "beat_id": "confronto"},  # pendente: recusa e pula
    )
    campaign, rules, state = world(plot)
    moved = go(campaign, state, "floresta")
    result, _ = run(campaign, rules, moved, len(state.events))
    kinds = [e.kind for e in result.state.events[len(moved.events) :]]
    # o último efeito recusa (marco pendente) e deixa o rastro `rule_skipped`
    assert kinds == ["beat_activated", "beat_done", "beat_activated", "beat_failed", "rule_skipped"]
    assert result.state.beats["chegada"] is BeatStatus.DONE
    assert result.state.beats["pista"] is BeatStatus.FAILED
    assert result.state.beats["confronto"] is BeatStatus.PENDING


def test_a_refused_beat_effect_leaves_a_trace_for_the_host(world):
    early = rule(
        "ceder",
        {"event": "move"},
        {"effect": "complete_beat", "beat_id": "confronto"},  # pendente: ainda não pode
    )
    campaign, rules, state = world(early)
    moved = go(campaign, state, "floresta")
    result, _ = run(campaign, rules, moved, len(state.events))
    new = result.state.events[len(moved.events) :]
    assert [e.kind for e in new] == ["rule_skipped"]
    skipped = new[0]
    assert skipped.data == {"rule_id": "ceder", "effect": "complete_beat", "beat_id": "confronto"}
    assert "ceder" in skipped.text
    assert "Confronto com o culto" in skipped.text
    assert "ainda não está ativo" in skipped.text
    assert result.texts == (skipped.text,)
    assert result.state.beats["confronto"] is BeatStatus.PENDING  # o estado não mudou


def test_a_pending_beat_that_needs_others_says_which(world):
    early = rule("cedo", {"event": "move"}, {"effect": "activate_beat", "beat_id": "confronto"})
    campaign, rules, state = world(early)
    moved = go(campaign, state, "floresta")
    result, _ = run(campaign, rules, moved, len(state.events))
    skipped = result.state.events[-1]
    assert skipped.kind == "rule_skipped"
    assert "A pista nas ruínas" in skipped.text  # o que falta concluir, pelo nome do marco


def test_a_beat_effect_that_has_nothing_left_to_do_is_not_a_warning(world):
    again = rule(
        "de-novo",
        {"event": "move"},
        {"effect": "activate_beat", "beat_id": "chegada"},
        {"effect": "complete_beat", "beat_id": "chegada"},
        {"effect": "complete_beat", "beat_id": "chegada"},  # já concluído: benigno
        {"effect": "fail_beat", "beat_id": "chegada"},  # idem
    )
    campaign, rules, state = world(again)
    moved = go(campaign, state, "floresta")
    result, _ = run(campaign, rules, moved, len(state.events))
    kinds = [e.kind for e in result.state.events[len(moved.events) :]]
    assert kinds == ["beat_activated", "beat_done"]


def test_a_formula_the_target_cannot_evaluate_skips_only_that_target(world):
    strong = rule(
        "forca",
        {"event": "move"},
        raise_(target="npc", npc_id="ferreiro", by="FOR"),
        raise_(target="npc", npc_id="sacerdote", by="FOR"),  # o sacerdote tem FOR 3
    )
    campaign, rules, state = world(strong)
    moved = go(campaign, state, "floresta")
    del moved.npcs["ferreiro"].attributes["FOR"]  # partida salva antes de o sistema ter FOR
    result, _ = run(campaign, rules, moved, len(state.events))
    assert result.state.npcs["ferreiro"].resources["STRESS"] == 0
    assert result.state.npcs["sacerdote"].resources["STRESS"] == 3


def test_npcs_here_skips_the_dead_and_items_skip_npcs(world, campaign_data):
    campaign_data["npcs"][1]["location_id"] = "vila"  # sacerdote junto do ferreiro
    welcome = rule(
        "chegada",
        {"event": "move", "to_location_id": "vila"},
        raise_(target="npcs_here", by="1d4"),
        {"effect": "give_item", "target": "npcs_here", "item": "x"},
    )
    campaign, rules, state = world(welcome)
    dead = apply_damage(
        state, campaign, target_kind="npc", target_id="ferreiro", amount=99, source="x"
    ).state
    back = go(campaign, go(campaign, dead, "floresta"), "vila")
    result, _ = run(campaign, rules, back, len(back.events) - 1)
    assert result.state.npcs["sacerdote"].resources["STRESS"] >= 1
    assert result.state.npcs["ferreiro"].resources["STRESS"] == 0
    assert result.state.rng_draws == back.rng_draws + 1  # o morto nem rola o dado
    kinds = [e.kind for e in result.state.events[len(back.events) :]]
    assert kinds == ["resource_changed"]


def test_an_npc_check_makes_the_npc_the_actor(world):
    nerves = rule(
        "nervos",
        {"event": "check"},
        raise_(target="actor"),
        when=[{"kind": "resource_at_most", "who": "actor", "resource": "STRESS", "value": 0}],
    )
    campaign, rules, state = world(nerves)
    checked = npc_check(
        state, campaign, rules, npc_id="sacerdote", skill_id="lutar", difficulty_id="normal"
    ).state
    result, _ = run(campaign, rules, checked, len(state.events))
    assert result.state.npcs["sacerdote"].resources["STRESS"] == 1
    assert stress(result.state, "aria") == 0


@pytest.mark.parametrize(
    "data",
    [{}, {"target_kind": "faction", "target_id": "aria"}],
    ids=["sem-quem", "tipo-desconhecido"],
)
def test_an_event_without_a_known_actor_leaves_actor_effects_without_target(world, data):
    hurt = rule(
        "dor", {"event": "damage"}, raise_(target="actor"), raise_(target="npc", npc_id="ferreiro")
    )
    campaign, rules, state = world(hurt)
    odd = state.model_copy(deep=True)
    odd.events.append(Event(turn=odd.turn, kind="damage", text="?", data=data))
    result, _ = run(campaign, rules, odd, len(state.events))
    assert stress(result.state, "aria") == 0
    assert result.state.npcs["ferreiro"].resources["STRESS"] == 1  # a regra rodou


def test_an_action_that_changes_nothing_adds_no_text(world):
    take = rule(
        "tirar",
        {"event": "move"},
        {"effect": "take_item", "target": "each_character", "item": "corda"},
    )
    campaign, rules, state = world(take)
    moved = go(campaign, state, "floresta")
    result, budget = run(campaign, rules, moved, len(state.events))
    assert result.state is moved
    assert result.texts == ()
    assert budget.steps == 1


def test_a_saved_game_out_of_step_with_the_content_skips_what_is_missing(world):
    # A carga conferiria; aqui a partida salva ficou para trás do arquivo: some o NPC, some o
    # recurso. O efeito pula, a regra segue.
    odd = rule(
        "velha",
        {"event": "move"},
        raise_(target="npc", npc_id="sacerdote"),
        {"effect": "set_resource", "target": "each_character", "resource": "MANA", "to": "1"},
        raise_(),
    )
    campaign, rules, state = world(odd)
    moved = go(campaign, state, "floresta")
    del moved.npcs["sacerdote"]
    result, _ = run(campaign, rules, moved, len(state.events))
    kinds = [e.kind for e in result.state.events[len(moved.events) :]]
    assert kinds == ["resource_changed", "resource_changed"]
    assert stress(result.state, "aria") == 1


def test_effects_do_not_copy_the_old_log_and_leave_the_input_intact(world):
    campaign, rules, state = world(rule("medo", {"event": "move"}, raise_(), raise_()))
    moved = go(campaign, state, "floresta")
    snapshot = moved.model_copy(deep=True)
    result, _ = run(campaign, rules, moved, len(state.events))
    old = len(moved.events)
    assert all(a is b for a, b in zip(result.state.events[:old], moved.events, strict=True))
    assert result.state.events[old:] != []
    assert moved == snapshot


def test_a_rule_on_damage_fires_for_each_one_hurt_by_the_same_effect(world):
    storm = rule(
        "tempestade",
        {"event": "move"},
        {"effect": "damage", "target": "each_character", "amount": "1"},
    )
    scar = rule(
        "cicatriz",
        {"event": "damage"},
        {"effect": "give_item", "target": "actor", "item": "cicatriz"},
    )
    campaign, rules, state = world(storm, scar)
    moved = go(campaign, state, "floresta")
    result, _ = run(campaign, rules, moved, len(state.events))
    assert "cicatriz" in result.state.characters["aria"].inventory
    assert "cicatriz" in result.state.characters["zed"].inventory


# --- o rastro (para o editor explicar uma regra) ------------------------------------------


def test_the_trace_is_off_by_default_and_changes_nothing_when_on(world):
    campaign, rules, state = world(rule("medo", {"event": "move"}, raise_()))
    moved = go(campaign, state, "floresta")
    since = len(state.events)
    plain = apply_rules(moved, campaign, rules, since=since, budget=RuleBudget())
    traced = apply_rules(moved, campaign, rules, since=since, budget=RuleBudget(), trace=True)
    assert plain.attempts == ()
    assert traced.state == plain.state
    assert traced.budget == plain.budget


def test_the_trace_tells_what_each_rule_that_heard_the_event_did(world):
    never = {"kind": "turn_at_least", "turn": 9}
    backup = {**rule("reserva", {"event": "move"}, raise_(), when=[never])}
    backup["otherwise"] = [raise_(by="2")]
    campaign, rules, state = world(
        rule("medo", {"event": "move"}, raise_()),
        rule("tarde", {"event": "move"}, raise_(), when=[never]),
        backup,
        rule("surda", {"event": "damage"}, raise_()),
    )
    moved = go(campaign, state, "floresta")
    run_ = apply_rules(
        moved, campaign, rules, since=len(state.events), budget=RuleBudget(), trace=True
    )
    assert [(a.rule_id, a.ran) for a in run_.attempts] == [
        ("medo", "then"),
        ("tarde", "none"),
        ("reserva", "otherwise"),
    ]
    first, late, _ = run_.attempts
    assert stress(first.before, "aria") == 0
    assert stress(late.before, "aria") == 1
    texts = [e.text for e in run_.state.events[first.first_event : first.end_event]]
    assert texts == ["Estresse de Aria: 0 → 1 (+1)", "Estresse de Zed: 0 → 1 (+1)"]
    assert late.first_event == late.end_event


def test_the_trace_includes_the_event_that_stopped_the_cascade(world):
    campaign, rules, state = world(rule("medo", {"event": "move"}, raise_()))
    moved = go(campaign, state, "floresta")
    spent = RuleBudget(steps=MAX_STEPS)
    run_ = apply_rules(moved, campaign, rules, since=len(state.events), budget=spent, trace=True)
    (attempt,) = run_.attempts
    assert run_.state.events[attempt.end_event - 1].kind == "rule_limit"
