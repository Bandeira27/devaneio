import pytest

from devaneio.engine import (
    add_character,
    advance_beats,
    advance_story,
    apply_damage,
    direct,
    holds,
    initial_state,
    move,
    npc_check,
    pass_turn,
    tension,
)
from devaneio.rng import Rng
from devaneio.rules import CheckOutcome
from devaneio.schema import (
    AtLocation,
    BeatDone,
    BeatStatus,
    Campaign,
    CheckPassed,
    Event,
    NpcDown,
    TurnAtLeast,
)

SEED = 21


@pytest.fixture
def state(campaign, rules):
    s = initial_state(campaign, rules, SEED)
    return add_character(
        s, campaign, rules, character_id="aria", name="Aria", attributes={"FOR": 3, "AGI": 1}
    ).state


def at(state, campaign, *path):
    for loc in path:
        state = move(state, campaign, to_location_id=loc).state
    return state


# --- condições -----------------------------------------------------------------


def with_check(state, *, skill="persuadir", outcome="success", actor_kind="character"):
    data = {"actor_kind": actor_kind, "actor_id": "x", "skill_id": skill, "outcome": outcome}
    new = state.model_copy(deep=True)
    new.events.append(Event(turn=state.turn, kind="check", text="t", data=data))
    return new


def test_check_passed_needs_a_character_success_in_that_skill(state, rules):
    cond = CheckPassed(kind="check_passed", skill_id="persuadir")
    assert not holds(cond, state, rules)
    assert holds(cond, with_check(state), rules)
    assert holds(cond, with_check(state, outcome="critical_success"), rules)
    assert not holds(cond, with_check(state, outcome="failure"), rules)
    assert not holds(cond, with_check(state, outcome="critical_failure"), rules)
    assert not holds(cond, with_check(state, skill="lutar"), rules)
    assert not holds(cond, with_check(state, actor_kind="npc"), rules)


def test_check_passed_with_a_location_only_counts_checks_made_there(state, campaign, rules):
    in_ruins = CheckPassed(kind="check_passed", skill_id="investigar", location_id="ruinas")
    # Um sucesso na vila não vale para as ruínas, mesmo com o grupo lá depois.
    village = with_check(state, skill="investigar")
    assert not holds(in_ruins, village, rules)
    arrived = at(village, campaign, "floresta", "ruinas")
    assert not holds(in_ruins, arrived, rules)
    # Só o teste feito com o grupo nas ruínas conta.
    assert holds(in_ruins, with_check(arrived, skill="investigar"), rules)
    # Sair das ruínas depois não desfaz o teste já passado.
    left = at(with_check(arrived, skill="investigar"), campaign, "floresta")
    assert holds(in_ruins, left, rules)
    # Falha, outra habilidade e teste de NPC nas ruínas não contam.
    assert not holds(in_ruins, with_check(arrived, skill="investigar", outcome="failure"), rules)
    assert not holds(in_ruins, with_check(arrived, skill="lutar"), rules)
    assert not holds(in_ruins, with_check(arrived, skill="investigar", actor_kind="npc"), rules)


def test_check_passed_with_a_location_on_a_group_that_never_moved(state, rules):
    here = CheckPassed(kind="check_passed", skill_id="persuadir", location_id="vila")
    elsewhere = CheckPassed(kind="check_passed", skill_id="persuadir", location_id="ruinas")
    passed = with_check(state)
    assert holds(here, passed, rules)
    assert not holds(elsewhere, passed, rules)


def test_conditions(state, campaign, rules):
    assert holds(AtLocation(kind="at_location", location_id="vila"), state, rules)
    assert not holds(AtLocation(kind="at_location", location_id="ruinas"), state, rules)
    assert not holds(NpcDown(kind="npc_down", npc_id="ferreiro"), state, rules)
    down = apply_damage(
        state, campaign, target_kind="npc", target_id="ferreiro", amount=99, source="x"
    ).state
    assert holds(NpcDown(kind="npc_down", npc_id="ferreiro"), down, rules)
    assert not holds(NpcDown(kind="npc_down", npc_id="fantasma"), state, rules)
    assert not holds(BeatDone(kind="beat_done", beat_id="chegada"), state, rules)
    assert holds(TurnAtLeast(kind="turn_at_least", turn=0), state, rules)
    assert not holds(TurnAtLeast(kind="turn_at_least", turn=1), state, rules)


# --- marcos --------------------------------------------------------------------


def test_advance_activates_root_beat_only(state, campaign, rules):
    after, texts = advance_beats(state, campaign, rules)
    assert texts == ("Marco ativado: Chegada à vila.",)
    assert after.beats == {
        "chegada": BeatStatus.ACTIVE,
        "pista": BeatStatus.PENDING,
        "confronto": BeatStatus.PENDING,
    }
    again, texts2 = advance_beats(after, campaign, rules)
    assert texts2 == ()
    assert again == after


def test_beats_follow_the_journey(state, campaign, rules):
    s, _ = advance_beats(state, campaign, rules)
    s, texts = advance_beats(at(s, campaign, "floresta"), campaign, rules)
    assert texts == ()  # chegada exige estar na vila e vencer a conversa
    s, texts = advance_beats(at(s, campaign, "vila"), campaign, rules)
    assert texts == ()  # na vila, mas sem a conversa vencida
    s, texts = advance_beats(with_check(s, skill="persuadir"), campaign, rules)
    assert texts == ("Marco concluído: Chegada à vila.",)  # pista exige ruínas
    s, texts = advance_beats(at(s, campaign, "floresta", "ruinas"), campaign, rules)
    assert texts == ("Marco ativado: A pista nas ruínas.",)
    assert s.beats["confronto"] is BeatStatus.PENDING  # exige pista concluída
    s, texts = advance_beats(s, campaign, rules)
    assert texts == ()  # nas ruínas, mas sem a investigação vencida
    s, texts = advance_beats(with_check(s, skill="investigar"), campaign, rules)
    assert texts == (
        "Marco concluído: A pista nas ruínas.",
        "Marco ativado: Confronto com o culto.",  # liberado na mesma passada
    )
    s = apply_damage(
        s, campaign, target_kind="npc", target_id="sacerdote", amount=99, source="x"
    ).state
    s, texts = advance_beats(s, campaign, rules)
    assert texts == ("Marco concluído: Confronto com o culto.",)
    assert set(s.beats.values()) == {BeatStatus.DONE}


def test_a_beat_that_was_just_activated_is_concluded_only_in_the_next_pass(state, campaign, rules):
    # O Vael cai antes da investigação: quando a pista é concluída o confronto já "valeria", mas
    # ativar e concluir no mesmo passo faria a vitória sair sem o confronto acontecer.
    s, _ = advance_beats(state, campaign, rules)
    s = apply_damage(
        s, campaign, target_kind="npc", target_id="sacerdote", amount=99, source="x"
    ).state
    s, _ = advance_beats(with_check(s, skill="persuadir"), campaign, rules)
    s, _ = advance_beats(at(s, campaign, "floresta", "ruinas"), campaign, rules)
    s, texts = advance_beats(with_check(s, skill="investigar"), campaign, rules)
    assert texts == (
        "Marco concluído: A pista nas ruínas.",
        "Marco ativado: Confronto com o culto.",
    )
    assert s.beats["confronto"] is BeatStatus.ACTIVE
    s, texts = advance_beats(s, campaign, rules)
    assert texts == ("Marco concluído: Confronto com o culto.",)
    assert set(s.beats.values()) == {BeatStatus.DONE}


# --- reações hostis ------------------------------------------------------------


def test_no_hostiles_in_the_village(state, campaign, rules):
    result = direct(state, campaign, rules)
    assert result.actions == ("Marco ativado: Chegada à vila.",)
    assert result.tension == 0.0
    assert result.text.endswith("Diretor: tensão 0.00; 1 ação(ões).")
    event = result.state.events[-1]
    assert event.kind == "director"
    assert event.data == {
        "tension": 0.0,
        "actions": list(result.actions),
        "hostiles": 0,
    }
    assert state.events[-1].kind == "character_joined"  # pureza


def test_the_director_event_counts_the_living_hostiles_in_sight(state, campaign, rules):
    s = at(state, campaign, "floresta", "ruinas")
    assert direct(s, campaign, rules).state.events[-1].data["hostiles"] == 1
    fallen = apply_damage(
        s, campaign, target_kind="npc", target_id="sacerdote", amount=99, source="x"
    ).state
    assert direct(fallen, campaign, rules).state.events[-1].data["hostiles"] == 0


def test_hostile_priest_attacks_at_the_ruins(state, campaign, rules):
    s = at(state, campaign, "floresta", "ruinas")
    s, _ = advance_beats(s, campaign, rules)
    rng = Rng(SEED, draws=s.rng_draws)
    rng.roll(1)  # sorteio do alvo (um só alvo, ainda assim um sorteio)
    predicted = npc_check(
        s.model_copy(update={"rng_draws": rng.draws}),
        campaign,
        rules,
        npc_id="sacerdote",
        skill_id="lutar",
        difficulty_id="normal",
    )
    result = direct(s, campaign, rules)
    kinds = [e.kind for e in result.state.events[len(s.events) :]]
    assert result.actions[0] == predicted.text
    assert result.actions[0].startswith("Irmão Vael testa Lutar (2d6 + FOR) contra Normal 9:")
    if predicted.outcome in (CheckOutcome.SUCCESS, CheckOutcome.CRITICAL_SUCCESS):
        assert result.actions[1].startswith("Irmão Vael ataca Aria com Punhos (1 + FOR):")
        assert kinds == ["check", "damage", "director"]
        assert result.state.characters["aria"].hp < 12
    else:
        assert result.actions[1] == "O ataque não acerta."
        assert kinds == ["check", "director"]
        assert result.state.characters["aria"].hp == 12
    assert result.tension > 0  # hostil presente
    assert direct(s, campaign, rules) == result  # determinístico


def test_every_hostile_outcome_shows_up_over_seeds(campaign, rules):
    hits = misses = 0
    for seed in range(30):
        s = initial_state(campaign, rules, seed)
        s = add_character(s, campaign, rules, character_id="aria", name="Aria").state
        s = at(s, campaign, "floresta", "ruinas")
        result = direct(s, campaign, rules)
        if result.state.characters["aria"].hp < 10:
            hits += 1
        else:
            misses += 1
    assert hits
    assert misses


def test_dead_or_friendly_npcs_do_not_attack(state, campaign, rules):
    s = at(state, campaign, "floresta", "ruinas")
    s = apply_damage(
        s, campaign, target_kind="npc", target_id="sacerdote", amount=99, source="x"
    ).state
    result = direct(s, campaign, rules)
    assert all("ataca" not in a for a in result.actions)
    assert result.tension == 0.0


def test_nobody_standing(state, campaign, rules):
    s = at(state, campaign, "floresta", "ruinas")
    s = apply_damage(
        s, campaign, target_kind="character", target_id="aria", amount=99, source="x"
    ).state
    result = direct(s, campaign, rules)
    assert "Irmão Vael não encontra ninguém de pé para atacar." in result.actions
    assert all(e.kind != "check" for e in result.state.events[len(s.events) :])


def test_tension_formula(state, campaign, rules):
    s = at(state, campaign, "floresta", "ruinas")  # hostil presente: 0.3 * min(1, 1/2) = 0.15
    assert tension(s, rules) == 0.15
    half = apply_damage(
        s, campaign, target_kind="character", target_id="aria", amount=6, source="x"
    ).state
    assert tension(half, rules) == 0.35  # + 0.4 * 0.5
    down = apply_damage(
        s, campaign, target_kind="character", target_id="aria", amount=12, source="x"
    ).state
    assert tension(down, rules) == 0.75  # 0.4 * 1 + 0.15 + 0.2 * 1
    assert tension(state, rules) == 0.0


def test_pass_turn_runs_director_then_ends_turn(state, campaign, rules):
    result = pass_turn(state, campaign, rules)
    assert result.state.turn == 1
    assert [e.kind for e in result.state.events[-2:]] == ["director", "turn_end"]
    assert result.state.events[-2].turn == 0
    assert result.text.endswith("Fim do turno 0. Começa o turno 1.")


def test_a_beat_activates_by_a_combined_resource_condition(campaign_data, rules):
    campaign_data["resources"] = [{"id": "FE", "name": "Fé", "max": 5}]
    campaign_data["beats"][0]["activate_when"] = [
        {
            "kind": "any",
            "of": [
                {"kind": "turn_at_least", "turn": 99},
                {"kind": "resource_at_least", "who": "any_character", "resource": "FE", "value": 3},
            ],
        }
    ]
    campaign = Campaign.model_validate(campaign_data)
    state = add_character(
        initial_state(campaign, rules, 1), campaign, rules, character_id="aria", name="Aria"
    ).state
    waiting, _ = advance_beats(state, campaign, rules)
    assert waiting.beats["chegada"] is BeatStatus.PENDING
    state.characters["aria"].resources["FE"] = 3
    active, _ = advance_beats(state, campaign, rules)
    assert active.beats["chegada"] is BeatStatus.ACTIVE


def test_a_beat_completes_when_a_negated_condition_holds(campaign_data, rules):
    campaign_data["beats"][0]["complete_when"] = [
        {"kind": "not", "condition": {"kind": "at_location", "location_id": "vila"}}
    ]
    campaign = Campaign.model_validate(campaign_data)
    active, _ = advance_beats(initial_state(campaign, rules, SEED), campaign, rules)
    assert active.beats["chegada"] is BeatStatus.ACTIVE
    done, _ = advance_beats(at(active, campaign, "floresta"), campaign, rules)
    assert done.beats["chegada"] is BeatStatus.DONE


# --- marcos e fatos que esperam uns pelos outros ------------------------------------------------


def linked(campaign_data) -> Campaign:
    """A chegada espera o segredo de Bram, que se revela na vila; o de Vael espera a chegada."""
    known = {"kind": "fact_revealed", "fact_id": "ferreiro-segredo"}
    campaign_data["beats"][0].update(
        activate_when=[known], complete_when=[{"kind": "at_location", "location_id": "vila"}]
    )
    village = {"kind": "at_location", "location_id": "vila"}
    campaign_data["facts"][0]["reveal_when"] = [village]
    campaign_data["facts"][1]["reveal_when"] = [{"kind": "beat_active", "beat_id": "chegada"}]
    return Campaign.model_validate(campaign_data)


def test_beats_and_facts_that_wait_for_each_other_move_together(campaign_data, rules):
    campaign = linked(campaign_data)
    told, _ = advance_story(initial_state(campaign, rules, SEED), campaign, rules)
    assert set(told.revealed_facts) == {"ferreiro-segredo", "sacerdote-segredo"}
    # Um marco não começa e termina na mesma passada, nem com um fato no meio.
    assert told.beats["chegada"] is BeatStatus.ACTIVE
    assert [e.kind for e in told.events] == ["reveal", "beat_activated", "reveal"]


def test_the_end_of_the_turn_moves_the_beat_that_waited_for_a_fact(campaign_data, rules):
    campaign = linked(campaign_data)
    result = direct(initial_state(campaign, rules, SEED), campaign, rules)
    assert result.state.beats["chegada"] is BeatStatus.ACTIVE
    assert result.state.events[-1].kind == "director"
