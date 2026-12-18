import pytest

from conftest import CAMPAIGN_PATH
from devaneio.engine import initial_state, recap
from devaneio.engine.recap import MAX_BEFORE, MAX_ELSEWHERE, MAX_HERE
from devaneio.game import execute, load_game, new_game, save_game
from devaneio.schema import Character, Event, GameState, Recap


@pytest.fixture
def state(campaign, rules) -> GameState:
    hero = Character(id="aria", name="Aria", attributes={"FOR": 2}, hp=10, max_hp=10)
    return initial_state(campaign, rules, 99, [hero])


def at_ruins(state: GameState) -> GameState:
    """O grupo nas ruínas, com o sacerdote; o ferreiro ficou na vila."""
    state.current_location_id = "ruinas"
    return state


def log(state: GameState, kind: str, text: str, *, turn: int = 0, **data) -> int:
    state.events.append(Event(turn=turn, kind=kind, text=text, data=data))
    return len(state.events) - 1


def texts(lines) -> list[str]:
    return [line.text for line in lines]


def everything(r: Recap) -> list[str]:
    return texts([*r.now, *r.here, *r.beats, *r.before, *r.elsewhere])


def test_now_says_where_the_group_is_and_how_it_is(state, campaign, rules):
    state.characters["aria"].hp = 4
    result = recap(at_ruins(state), campaign, rules)
    assert "Local: Ruínas do Templo" in texts(result.now)[0]
    assert "Aria (hp 4/10)" in texts(result.now)[1]


def test_now_lists_who_is_here_and_who_fell(state, campaign, rules):
    at_ruins(state)
    state.npcs["sacerdote"].alive = False
    result = recap(state, campaign, rules)
    assert any("Irmão Vael (caído)" in t for t in texts(result.now))


def test_a_fresh_game_has_only_the_present(state, campaign, rules):
    result = recap(state, campaign, rules)
    assert result.here == []
    assert result.beats == []
    assert result.before == []
    assert result.elsewhere == []


def test_what_happened_with_someone_here_goes_to_here(state, campaign, rules):
    at_ruins(state)
    log(
        state,
        "check",
        "Aria testa Persuadir ... total 9, sucesso",
        turn=2,
        actor_kind="character",
        actor_id="aria",
        target_kind="npc",
        target_id="sacerdote",
        skill_id="persuadir",
        outcome="success",
        attack=False,
    )
    result = recap(state, campaign, rules)
    assert [line.turn for line in result.here] == [2]
    assert "Aria" in result.here[0].text
    assert "Irmão Vael" in result.here[0].text
    assert "sucesso" in result.here[0].text


def test_dice_math_stays_out_of_the_memory(state, campaign, rules):
    at_ruins(state)
    log(
        state,
        "check",
        "Aria testa Persuadir (PRE) contra Normal 8: 2d6 [3, 4] → total 9, sucesso",
        actor_kind="character",
        actor_id="aria",
        target_kind="npc",
        target_id="sacerdote",
        skill_id="persuadir",
        outcome="success",
        attack=False,
    )
    assert "2d6" not in " ".join(everything(recap(state, campaign, rules)))


def test_an_attack_that_misses_says_who_was_the_target(state, campaign, rules):
    at_ruins(state)
    log(
        state,
        "check",
        "...",
        actor_kind="character",
        actor_id="aria",
        target_kind="npc",
        target_id="sacerdote",
        outcome="failure",
        attack=True,
    )
    line = recap(state, campaign, rules).here[0].text
    assert "atacou Irmão Vael" in line
    assert "falha" in line


def test_a_blow_that_drops_someone_is_told(state, campaign, rules):
    at_ruins(state)
    log(
        state,
        "damage",
        "...",
        target_kind="npc",
        target_id="sacerdote",
        amount=9,
        hp_before=9,
        hp_after=0,
        incapacitated=True,
    )
    assert "Irmão Vael caiu" in recap(state, campaign, rules).here[0].text


def test_a_conversation_goes_to_whoever_was_spoken_to(state, campaign, rules):
    at_ruins(state)
    log(
        state,
        "talk",
        "Aria pergunta ao Sacerdote sobre o ritual: «Ninguém sai vivo.»",
        actor_kind="character",
        actor_id="aria",
        target_kind="npc",
        target_id="sacerdote",
    )
    assert "ritual" in recap(state, campaign, rules).here[0].text


def test_what_happened_with_someone_elsewhere_goes_to_elsewhere(state, campaign, rules):
    log(
        state,
        "talk",
        "Aria pergunta ao Ferreiro sobre a espada: «Foi forjada aqui.»",
        actor_kind="character",
        actor_id="aria",
        target_kind="npc",
        target_id="ferreiro",
    )
    at_ruins(state)
    result = recap(state, campaign, rules)
    assert result.here == []
    assert "espada" in result.elsewhere[0].text


def test_beats_done_or_failed_are_kept_but_not_the_activations(state, campaign, rules):
    log(state, "beat_activated", "Marco ativado: Chegada.", beat_id="chegada", status="active")
    log(state, "beat_done", "Marco concluído: Chegada.", turn=1, beat_id="chegada", status="done")
    log(state, "beat_failed", "Marco falhou: Pista.", turn=3, beat_id="pista", status="failed")
    result = recap(state, campaign, rules)
    assert texts(result.beats) == ["Marco concluído: Chegada.", "Marco falhou: Pista."]
    assert [line.turn for line in result.beats] == [1, 3]


def test_memorable_moments_of_before_are_moves_reveals_and_falls(state, campaign, rules):
    log(state, "move", "O grupo vai de Vila para Floresta.", turn=1)
    log(state, "reveal", "Revelado: O ferreiro sabe do ritual.", turn=2)
    log(
        state,
        "damage",
        "...",
        turn=3,
        target_kind="character",
        target_id="aria",
        amount=10,
        hp_after=0,
        incapacitated=True,
    )
    result = recap(state, campaign, rules)
    assert "O grupo vai de Vila para Floresta." in texts(result.before)
    assert "Revelado: O ferreiro sabe do ritual." in texts(result.before)
    assert any("Aria caiu" in t for t in texts(result.before))


def test_the_noise_of_the_log_is_not_memory(state, campaign, rules):
    log(state, "director", "Diretor: tensão 0.10; nada a fazer.")
    log(state, "turn_end", "Fim do turno 0.")
    log(state, "resource_changed", "Aria perde 1 de Estresse", target_kind="character")
    result = recap(state, campaign, rules)
    assert result.before == []
    assert result.here == []
    assert result.elsewhere == []


def test_events_hidden_from_the_group_never_show_up(state, campaign, rules):
    at_ruins(state)
    secret = log(
        state,
        "talk",
        "Aria ouve o segredo do Sacerdote: «O cofre está sob o altar.»",
        actor_kind="character",
        actor_id="aria",
        target_kind="npc",
        target_id="sacerdote",
    )
    hidden_move = log(state, "move", "O grupo vai para o Porão Secreto.")
    result = recap(state, campaign, rules, hide_events=frozenset({secret, hidden_move}))
    joined = " ".join(everything(result))
    assert "cofre" not in joined
    assert "Porão" not in joined


def test_disposition_only_goes_to_the_host_side(state, campaign, rules):
    at_ruins(state)
    log(
        state,
        "disposition_changed",
        "Disposição de Sacerdote: 0 → -3 (-3)",
        target_kind="npc",
        target_id="sacerdote",
    )
    assert recap(state, campaign, rules).here == []
    private = recap(state, campaign, rules, include_private=True)
    assert "Disposição de Sacerdote" in private.here[0].text


def test_a_game_with_many_events_stays_small_and_keeps_the_newest(state, campaign, rules):
    at_ruins(state)
    for turn in range(300):
        log(state, "move", f"Viagem {turn}.", turn=turn)
        log(
            state,
            "talk",
            f"Conversa {turn} com o Sacerdote",
            turn=turn,
            actor_kind="character",
            actor_id="aria",
            target_kind="npc",
            target_id="sacerdote",
        )
        log(
            state,
            "talk",
            f"Conversa {turn} com o Ferreiro",
            turn=turn,
            actor_kind="character",
            actor_id="aria",
            target_kind="npc",
            target_id="ferreiro",
        )
    result = recap(state, campaign, rules)
    assert len(result.here) == MAX_HERE
    assert len(result.before) == MAX_BEFORE
    assert len(result.elsewhere) == MAX_ELSEWHERE
    assert result.here[-1].text == "Conversa 299 com o Sacerdote"
    assert result.before[-1].text == "Viagem 299."


def test_an_old_game_without_targets_does_not_break(state, campaign, rules):
    at_ruins(state)
    log(state, "check", "Aria testa Percepção, falha", actor_kind="character", actor_id="aria")
    log(state, "damage", "Aria sofre 2 de dano", target_kind="character", target_id="aria")
    log(state, "talk", "Alguém falou com alguém")
    result = recap(state, campaign, rules)
    assert result.here == []


def test_events_naming_things_that_left_the_campaign_do_not_break(state, campaign, rules):
    log(
        state,
        "check",
        "...",
        actor_kind="npc",
        actor_id="fantasma",
        target_kind="character",
        target_id="aria",
        skill_id="sumiu",
        outcome="success",
        attack=True,
    )
    recap(state, campaign, rules)


def test_it_does_not_touch_its_input(state, campaign, rules):
    at_ruins(state)
    log(state, "move", "O grupo vai de Vila para Ruínas.")
    before = state.model_copy(deep=True)
    recap(state, campaign, rules)
    assert state == before


def test_recap_roundtrips_as_json(state, campaign, rules):
    result = recap(at_ruins(state), campaign, rules)
    assert Recap.model_validate_json(result.model_dump_json()) == result


def test_the_memory_survives_closing_and_reopening_the_game(tmp_path):
    session = new_game(CAMPAIGN_PATH, tmp_path / "p.json", seed=7)
    for line in ('entrar aria "Aria" FOR=3 AGI=1 +espada', "ir floresta", "ir ruinas", "fim"):
        session, _ = execute(session, line)
    save_game(session)
    reopened = load_game(session.save_path)
    memory = recap(reopened.state, reopened.campaign, reopened.rules)
    assert memory == recap(session.state, session.campaign, session.rules)
    assert "Local: Ruínas do Templo" in texts(memory.now)
    assert any("Floresta Cinzenta" in t for t in texts(memory.before))


def test_a_social_check_with_a_target_goes_to_the_story_of_that_npc(tmp_path):
    session = new_game(CAMPAIGN_PATH, tmp_path / "p.json", seed=7)
    for line in ('entrar aria "Aria"', "testar persuadir normal ferreiro"):
        session, _ = execute(session, line)
    memory = recap(session.state, session.campaign, session.rules)
    assert any("Aria testou Persuadir em Bram" in t for t in texts(memory.here))
