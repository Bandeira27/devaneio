import pytest

from devaneio.engine import EngineError, add_character, give_item, initial_state, take_item
from devaneio.schema import GameState

SEED = 99


@pytest.fixture
def state(campaign, rules) -> GameState:
    s = initial_state(campaign, rules, SEED)
    return add_character(
        s, campaign, rules, character_id="aria", name="Aria", inventory=["tocha"]
    ).state


def test_give_is_pure_and_logged(state):
    result = give_item(state, character_id="aria", item=" tocha ")
    assert state.characters["aria"].inventory == ["tocha"]
    assert result.state.characters["aria"].inventory == ["tocha", "tocha"]  # repetido vale
    assert result.changed
    assert result.text == "Aria recebe tocha"
    event = result.state.events[-1]
    assert event.kind == "item_gained"
    assert event.turn == state.turn
    assert event.data == {"target_kind": "character", "target_id": "aria", "item": "tocha"}
    assert result.state.rng_draws == state.rng_draws


def test_take_removes_one_and_logs(state):
    two = give_item(state, character_id="aria", item="tocha").state
    result = take_item(two, character_id="aria", item="tocha")
    assert result.state.characters["aria"].inventory == ["tocha"]
    assert result.state.events[-1].kind == "item_lost"
    assert result.text == "Aria perde tocha"
    assert two.characters["aria"].inventory == ["tocha", "tocha"]


def test_taking_what_is_not_there_changes_nothing(state):
    result = take_item(state, character_id="aria", item="corda")
    assert result.state is state
    assert not result.changed
    assert result.text == "Aria não tem corda; nada muda"


@pytest.mark.parametrize(
    ("character_id", "item", "message"),
    [
        ("ninguem", "tocha", r"personagem 'ninguem' não está no estado"),
        ("aria", "   ", r"o item precisa ter de 1 a 40 caracteres"),
        ("aria", "x" * 41, r"o item precisa ter de 1 a 40 caracteres"),
    ],
)
def test_refusals(state, character_id, item, message):
    with pytest.raises(EngineError, match=message):
        give_item(state, character_id=character_id, item=item)
    with pytest.raises(EngineError, match=message):
        take_item(state, character_id=character_id, item=item)
