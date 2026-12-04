import pytest

from devaneio.engine import initial_state, move, note_known
from devaneio.schema import GameState, validate_against_campaign


@pytest.fixture
def state(campaign, rules):
    return initial_state(campaign, rules, 1)


def test_the_initial_state_knows_the_first_scene(state):
    assert state.known_locations == {"vila": 0}
    assert state.known_npcs == {"ferreiro": 0}


def test_note_known_marks_the_place_and_who_is_there(state):
    state.turn = 3
    state.current_location_id = "ruinas"
    result = note_known(state)
    assert result.known_locations == {"vila": 0, "ruinas": 3}
    assert result.known_npcs == {"ferreiro": 0, "sacerdote": 3}


def test_note_known_keeps_the_first_turn_it_was_seen(state):
    state.turn = 5
    assert note_known(state) is state  # nada novo: o mesmo estado, sem cópia
    assert state.known_locations["vila"] == 0


def test_note_known_does_not_touch_the_input(state):
    state.turn = 2
    state.current_location_id = "floresta"
    before = state.model_copy(deep=True)
    note_known(state)
    assert state == before


def test_note_known_adds_no_event(state):
    state.current_location_id = "ruinas"
    assert note_known(state).events == []


def test_someone_who_fell_is_still_known(state):
    state.npcs["ferreiro"].alive = False
    state.known_npcs = {}
    assert note_known(state).known_npcs == {"ferreiro": 0}


def test_moving_remembers_the_new_place_and_keeps_the_old(state, campaign):
    state.turn = 2
    result = move(state, campaign, to_location_id="floresta").state
    assert result.known_locations == {"vila": 0, "floresta": 2}
    assert result.known_npcs == {"ferreiro": 0}
    assert len(result.events) == 1  # o evento de movimento já faz a mesa reler o estado


def test_moving_where_an_npc_is_remembers_the_npc(state, campaign):
    a = move(state, campaign, to_location_id="floresta").state
    a.turn = 4
    b = move(a, campaign, to_location_id="ruinas").state
    assert b.known_npcs == {"ferreiro": 0, "sacerdote": 4}


def test_going_back_to_a_known_place_keeps_the_first_turn(state, campaign):
    a = move(state, campaign, to_location_id="floresta").state
    a.turn = 2
    b = move(a, campaign, to_location_id="vila").state
    assert b.known_locations == {"vila": 0, "floresta": 0}
    assert b.known_npcs == {"ferreiro": 0}


def test_an_npc_without_a_place_is_never_known(campaign, rules):
    campaign.npcs[0].location_id = None
    state = initial_state(campaign, rules, 1)
    assert state.known_npcs == {}


def test_a_saved_game_without_the_fields_loads_empty(state):
    data = state.model_dump(mode="json")
    del data["known_npcs"], data["known_locations"]
    old = GameState.model_validate(data)
    assert old.known_npcs == {}
    assert old.known_locations == {}


def test_known_ids_must_exist_in_the_campaign(state, campaign):
    state.known_locations["lua"] = 1
    state.known_npcs["fantasma"] = 1
    errors = validate_against_campaign(state, campaign)
    assert "local conhecido 'lua' não existe na campanha" in errors
    assert "npc conhecido 'fantasma' não existe na campanha" in errors
