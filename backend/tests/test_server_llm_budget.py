"""O teto diário de pedidos ao mestre, no servidor inteiro: configurável, compartilhado entre os tipos de chamada."""

import pytest

from conftest import CAMPAIGN_PATH, make_storage
from devaneio.server import ApiFailure
from devaneio.server import __main__ as entry
from devaneio.server.llm_budget import LlmBudget
from devaneio.server.llm_gate import COPILOT, SAY, TALK, reserve

DAY = 86400.0
NOON = 1_800_000_000.0
TABLE = "0123456789abcdef"


class Clock:
    def __init__(self):
        self.now = NOON

    def __call__(self):
        return self.now


@pytest.fixture
def clock():
    return Clock()


def test_the_budget_allows_the_limit_then_refuses(clock):
    budget = LlmBudget(2, clock)
    assert [budget.try_spend() for _ in range(3)] == [True, True, False]


def test_the_budget_starts_over_the_next_day(clock):
    budget = LlmBudget(1, clock)
    assert budget.try_spend()
    assert not budget.try_spend()
    clock.now += 2 * DAY
    assert budget.try_spend()


def test_a_limit_of_zero_means_no_ceiling(clock):
    budget = LlmBudget(0, clock)
    assert all(budget.try_spend() for _ in range(1000))


def test_a_negative_limit_is_refused(clock):
    with pytest.raises(ValueError, match="teto"):
        LlmBudget(-1, clock)


@pytest.fixture
def storage(tmp_path, clock):
    return make_storage(tmp_path / "mesas", max_tables=2, wall_clock=clock, llm_daily_limit=3)


def spend(storage, slot, key):
    reserve(storage, TABLE, slot, key, 0)
    storage.leave_slot(TABLE, slot.kind)


def test_every_kind_of_call_spends_the_same_daily_budget(storage):
    spend(storage, SAY, "p1")
    spend(storage, TALK, "p1")
    spend(storage, COPILOT, "mesa")
    with pytest.raises(ApiFailure) as info:
        reserve(storage, TABLE, SAY, "p2", 0)
    assert (info.value.status, info.value.code) == (429, "llm_budget_exhausted")


def test_a_refusal_for_the_budget_leaves_the_slot_free(storage):
    for key in ("a", "b", "c"):
        spend(storage, SAY, key)
    with pytest.raises(ApiFailure):
        reserve(storage, TABLE, SAY, "d", 0)
    assert storage.enter_slot(TABLE, SAY.kind)  # a vaga não ficou presa na recusa


def test_a_call_refused_for_the_interval_does_not_spend_the_budget(storage):
    reserve(storage, TABLE, SAY, "p1", 30)
    storage.leave_slot(TABLE, SAY.kind)
    for _ in range(5):
        with pytest.raises(ApiFailure) as info:
            reserve(storage, TABLE, SAY, "p1", 30)
        assert info.value.code == "say_rate_limited"
    spend(storage, COPILOT, "mesa")  # sobra para mais dois
    spend(storage, COPILOT, "outra")


def test_the_budget_comes_back_the_next_day(storage, clock):
    for key in ("a", "b", "c"):
        spend(storage, SAY, key)
    clock.now += 2 * DAY
    spend(storage, SAY, "a")


def test_the_server_options_reach_the_storage_and_the_listener(tmp_path, monkeypatch):
    root = tmp_path / "campanhas"
    root.mkdir()
    (root / "sombra-do-vale.json").write_text(
        CAMPAIGN_PATH.read_text(encoding="utf-8"), encoding="utf-8"
    )
    seen = {}

    class Quiet:
        server_address = ("127.0.0.1", 0)

        def serve_forever(self):
            raise KeyboardInterrupt

        def server_close(self):
            pass

    def fake_make_server(*args, **kwargs):
        seen.update(kwargs)
        seen["storage"] = args[2].storage
        return Quiet()

    monkeypatch.setattr(entry, "make_server", fake_make_server)
    args = [
        "--campanhas",
        str(root),
        "--dados",
        str(tmp_path / "d"),
        "--sem-navegador",
        "--porta",
        "0",
    ]
    assert entry.main([*args, "--teto-llm-dia", "7", "--max-conexoes", "9"]) == 0
    assert seen["max_connections"] == 9
    assert seen["storage"].llm_budget.limit == 7
    with pytest.raises(SystemExit):
        entry.main([*args, "--teto-llm-dia", "-1"])


def test_remaining_counts_down_and_resets_the_next_day(clock):
    budget = LlmBudget(2, clock)
    assert budget.remaining() == 2
    budget.try_spend()
    assert budget.remaining() == 1
    clock.now += 2 * DAY
    assert budget.remaining() == 2


def test_remaining_is_none_without_a_ceiling(clock):
    assert LlmBudget(0, clock).remaining() is None
