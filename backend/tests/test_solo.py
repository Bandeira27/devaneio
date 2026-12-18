"""O turno do terminal: fecha sozinho quando todos já fizeram a ação principal, como na mesa."""

import pytest

from conftest import CAMPAIGN_PATH
from devaneio.game import (
    CommandError,
    close_turn_if_all_acted,
    execute,
    new_game,
    spent_action,
)


@pytest.fixture
def session(tmp_path):
    base = new_game(CAMPAIGN_PATH, tmp_path / "partida.json", seed=7)
    session, _ = execute(base, 'entrar aria "Aria" FOR=3 AGI=1')
    return session


def test_testing_attacking_and_going_spend_the_main_action(session):
    assert spent_action(session, "testar lutar normal") == "aria"
    assert spent_action(session, "atacar punhos ferreiro") == "aria"
    assert spent_action(session, "ir floresta") == "aria"


def test_reading_and_acting_for_nobody_spend_nothing(session):
    assert spent_action(session, "olhar") is None
    assert spent_action(session, "ficha") is None
    assert spent_action(session, "fim") is None
    assert spent_action(session, "") is None


def test_the_prefix_names_who_acted(session):
    session, _ = execute(session, 'entrar bia "Bia"')
    assert spent_action(session, "bia: testar lutar normal") == "bia"
    with pytest.raises(CommandError):  # sem prefixo, com dois personagens, não há quem agiu
        spent_action(session, "testar lutar normal")


def test_a_talk_spends_the_action_only_when_the_topic_costs_it(session):
    # Em "A Sombra do Vale" nenhum tópico custa ação: falar é de graça.
    assert spent_action(session, "falar ferreiro oficio") is None
    assert spent_action(session, "falar ferreiro") is None


def test_the_turn_closes_when_the_only_character_has_acted(session):
    acted = {"aria": session.state.turn}
    closed, text = close_turn_if_all_acted(session, acted)
    assert closed.state.turn == session.state.turn + 1
    assert "Fim do turno" in text
    assert closed.state.events[-1].kind == "turn_end"


def test_the_turn_waits_for_everyone_who_is_standing(session):
    session, _ = execute(session, 'entrar bia "Bia"')
    waiting, text = close_turn_if_all_acted(session, {"aria": session.state.turn})
    assert (waiting, text) == (session, "")
    closed, _ = close_turn_if_all_acted(
        session, {"aria": session.state.turn, "bia": session.state.turn}
    )
    assert closed.state.turn == session.state.turn + 1


def test_an_action_from_an_old_turn_does_not_count(session):
    unchanged, text = close_turn_if_all_acted(session, {"aria": session.state.turn - 1})
    assert (unchanged, text) == (session, "")


def test_nobody_in_the_game_means_no_turn_to_close(tmp_path):
    empty = new_game(CAMPAIGN_PATH, tmp_path / "vazia.json", seed=7)
    assert close_turn_if_all_acted(empty, {}) == (empty, "")


def test_the_director_answers_the_action_when_the_turn_closes(session):
    # O sacerdote hostil, nas ruínas, ataca quando o turno fecha: sem isso ninguém reagiria.
    session, _ = execute(session, "ir floresta")
    session, _ = execute(session, "ir ruinas")
    closed, text = close_turn_if_all_acted(session, {"aria": session.state.turn})
    assert "Irmão Vael" in text
    assert closed.state.events[-1].kind == "turn_end"
