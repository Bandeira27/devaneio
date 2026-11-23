import pytest

from devaneio.engine import EngineError, apply_damage, change_disposition, initial_state
from devaneio.schema import GameState

SEED = 99


@pytest.fixture
def state(campaign, rules) -> GameState:
    return initial_state(campaign, rules, SEED)


def test_change_is_pure_and_logged(state, campaign):
    before = state.npcs["ferreiro"].disposition
    result = change_disposition(state, campaign, npc_id="ferreiro", by=-3)
    assert state.npcs["ferreiro"].disposition == before
    assert result.state.npcs["ferreiro"].disposition == before - 3
    assert (result.before, result.after) == (before, before - 3)
    assert result.text == f"Disposição de Bram: {before} → {before - 3} (-3)"
    event = result.state.events[-1]
    assert event.kind == "disposition_changed"
    assert event.data["delta"] == -3
    assert event.data["target_kind"] == "npc"
    assert event.data["npc_locations"] == {"ferreiro": "vila"}
    assert result.state.rng_draws == state.rng_draws


@pytest.mark.parametrize(
    ("npc_id", "by", "message"),
    [
        ("ferreiro", 0, r"diferente de zero"),
        ("ninguem", 1, r"npc 'ninguem' não está no estado"),
    ],
)
def test_refusals(state, campaign, npc_id, by, message):
    with pytest.raises(EngineError, match=message):
        change_disposition(state, campaign, npc_id=npc_id, by=by)


def test_a_dead_npc_does_not_change_its_mind(state, campaign):
    dead = apply_damage(
        state, campaign, target_kind="npc", target_id="ferreiro", amount=99, source="x"
    ).state
    with pytest.raises(EngineError, match=r"npc 'ferreiro' está morto"):
        change_disposition(dead, campaign, npc_id="ferreiro", by=1)
