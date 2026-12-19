"""O que as chamadas ao mestre deixam nas métricas: pedido, resultado, duração e o que resta do teto."""

import pytest

from conftest import make_storage
from devaneio.server import ApiFailure
from devaneio.server.llm_gate import COPILOT, SAY, measured, reserve
from devaneio.server.metrics import Metrics

TABLE = "0123456789abcdef"


@pytest.fixture
def metrics():
    return Metrics(version="1", commit="x")


@pytest.fixture
def storage(tmp_path, metrics):
    return make_storage(tmp_path / "mesas", max_tables=2, llm_daily_limit=1, metrics=metrics)


def found(metrics):
    return metrics.render().splitlines()


def test_a_call_that_returns_is_counted_ok_with_its_duration(storage, metrics):
    with measured(storage, SAY):
        pass
    assert 'devaneio_llm_requests_total{kind="say",result="ok"} 1' in found(metrics)
    assert 'devaneio_llm_request_duration_seconds_count{kind="say"} 1' in found(metrics)


def test_an_llm_that_fails_is_counted_as_error(storage, metrics):
    with pytest.raises(ApiFailure), measured(storage, COPILOT):
        raise ApiFailure(502, "llm_unavailable", "fora")
    assert 'devaneio_llm_requests_total{kind="copilot",result="error"} 1' in found(metrics)


def test_a_refusal_after_the_llm_answered_is_still_ok(storage, metrics):
    with pytest.raises(ApiFailure), measured(storage, SAY):
        raise ApiFailure(422, "command_refused", "não vale")
    assert 'devaneio_llm_requests_total{kind="say",result="ok"} 1' in found(metrics)


def test_an_unexpected_exception_is_counted_as_error_and_still_raised(storage, metrics):
    with pytest.raises(RuntimeError), measured(storage, SAY):
        raise RuntimeError("bug")
    assert 'devaneio_llm_requests_total{kind="say",result="error"} 1' in found(metrics)


def test_the_gate_refusing_counts_as_limited_without_a_duration(storage, metrics):
    reserve(storage, TABLE, SAY, "p1", 0)
    storage.leave_slot(TABLE, SAY.kind)
    with pytest.raises(ApiFailure):
        reserve(storage, TABLE, SAY, "p1", 0)  # o teto de 1 por dia já foi gasto
    assert 'devaneio_llm_requests_total{kind="say",result="limited"} 1' in found(metrics)
    assert not any("duration_seconds_count" in line for line in found(metrics))


def test_the_remaining_budget_is_a_gauge(storage, metrics):
    assert "devaneio_llm_daily_limit_remaining 1" in found(metrics)
    reserve(storage, TABLE, SAY, "p1", 0)
    assert "devaneio_llm_daily_limit_remaining 0" in found(metrics)


def test_without_a_ceiling_there_is_no_remaining_sample(tmp_path):
    metrics = Metrics(version="1", commit="x")
    make_storage(tmp_path / "m", max_tables=2, metrics=metrics)
    assert not any(
        line.startswith("devaneio_llm_daily_limit_remaining ") for line in found(metrics)
    )


def test_storage_without_metrics_works_as_before(tmp_path):
    storage = make_storage(tmp_path / "m", max_tables=2)
    with measured(storage, SAY):
        pass
