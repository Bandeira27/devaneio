"""O registro de métricas: contadores, histogramas, fontes lidas na hora e o texto do Prometheus."""

import threading

import pytest

from devaneio.server.metrics import HTTP_BUCKETS, LLM_BUCKETS, Metrics
from prometheus_text import names, samples, value

REQUESTS = "devaneio_http_requests_total"
HTTP_SECONDS = "devaneio_http_request_duration_seconds"
LLM_REQUESTS = "devaneio_llm_requests_total"
LLM_SECONDS = "devaneio_llm_request_duration_seconds"


def make() -> Metrics:
    return Metrics(version="1.2.3", commit="abc1234")


def test_a_request_is_counted_by_route_method_and_status_class():
    metrics = make()
    metrics.observe_request("/health", "GET", 200, 0.01)
    metrics.observe_request("/health", "GET", 204, 0.01)
    metrics.observe_request("/health", "GET", 503, 0.01)
    text = metrics.render()
    assert value(text, REQUESTS, route="/health", method="GET", status_class="2xx") == 2
    assert value(text, REQUESTS, route="/health", method="GET", status_class="5xx") == 1


def test_the_duration_histogram_is_cumulative_with_sum_and_count():
    metrics = make()
    metrics.observe_request("/health", "GET", 200, 0.004)
    metrics.observe_request("/health", "GET", 200, 0.3)
    text = metrics.render()
    assert value(text, f"{HTTP_SECONDS}_bucket", route="/health", le="0.005") == 1
    assert value(text, f"{HTTP_SECONDS}_bucket", route="/health", le="0.25") == 1
    assert value(text, f"{HTTP_SECONDS}_bucket", route="/health", le="0.5") == 2
    assert value(text, f"{HTTP_SECONDS}_bucket", route="/health", le="+Inf") == 2
    assert value(text, f"{HTTP_SECONDS}_count", route="/health") == 2
    assert value(text, f"{HTTP_SECONDS}_sum", route="/health") == pytest.approx(0.304)


def test_the_buckets_are_the_ones_in_the_contract():
    assert HTTP_BUCKETS == (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10)
    assert LLM_BUCKETS == (0.5, 1, 2, 5, 10, 20, 30, 60)


def test_whole_number_buckets_are_written_with_a_decimal_place():
    """O Prometheus 2 guarda o ``le`` como veio, e ``docs/metricas.md`` promete esta escrita; ``value`` a normaliza."""
    metrics = make()
    metrics.observe_request("/health", "GET", 200, 0.01)
    metrics.observe_llm("say", "ok", 1)
    text = metrics.render()
    assert f'{HTTP_SECONDS}_bucket{{le="1.0",route="/health"}} 1.0' in text.splitlines()
    assert f'{LLM_SECONDS}_bucket{{kind="say",le="1.0"}} 1.0' in text.splitlines()


def test_a_method_outside_the_known_set_is_labelled_other():
    metrics = make()
    metrics.observe_request("unknown", "BREW", 405, 0.001)
    text = metrics.render()
    assert value(text, REQUESTS, route="unknown", method="OTHER", status_class="4xx") == 1


def test_connections_open_is_a_gauge_that_goes_up_and_down():
    metrics = make()
    metrics.connection_opened()
    metrics.connection_opened()
    metrics.connection_closed()
    assert value(metrics.render(), "devaneio_http_connections_open") == 1


def test_rejected_connections_are_counted():
    metrics = make()
    metrics.connection_rejected()
    metrics.connection_rejected()
    assert value(metrics.render(), "devaneio_http_connections_rejected_total") == 2


def test_build_info_carries_version_and_commit_with_value_one():
    text = make().render()
    assert value(text, "devaneio_build_info", version="1.2.3", commit="abc1234") == 1


def test_each_metric_has_help_and_type_before_its_samples():
    found = make().render().splitlines()
    assert "# TYPE devaneio_http_requests_total counter" in found
    assert "# TYPE devaneio_http_request_duration_seconds histogram" in found
    assert "# TYPE devaneio_http_connections_open gauge" in found
    assert any(line.startswith("# HELP devaneio_http_requests_total ") for line in found)


def test_only_the_documented_series_come_out():
    metrics = make()
    metrics.observe_request("/health", "GET", 200, 0.01)
    metrics.observe_llm("say", "ok", 1)
    metrics.add_counter("backup_failures_total", "Falhas do backup.", lambda: 0)
    assert names(metrics.render()) == {
        REQUESTS,
        f"{HTTP_SECONDS}_bucket",
        f"{HTTP_SECONDS}_sum",
        f"{HTTP_SECONDS}_count",
        "devaneio_http_connections_open",
        "devaneio_http_connections_rejected_total",
        LLM_REQUESTS,
        f"{LLM_SECONDS}_bucket",
        f"{LLM_SECONDS}_sum",
        f"{LLM_SECONDS}_count",
        "devaneio_backup_failures_total",
        "devaneio_build_info",
    }


def test_two_servers_in_the_same_process_do_not_share_counts():
    first, second = make(), make()
    first.connection_rejected()
    assert value(second.render(), "devaneio_http_connections_rejected_total") == 0


def test_a_label_value_with_quotes_or_newlines_cannot_break_the_format():
    metrics = make()
    route = 'a"b\nc\\d'
    metrics.observe_request(route, "GET", 200, 0.001)
    text = metrics.render()
    assert 'route="a\\"b\\nc\\\\d"' in text
    assert value(text, REQUESTS, route=route, method="GET", status_class="2xx") == 1


def test_counting_from_many_threads_loses_nothing():
    metrics = make()

    def work() -> None:
        for _ in range(500):
            metrics.observe_request("/health", "GET", 200, 0.001)

    threads = [threading.Thread(target=work) for _ in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    text = metrics.render()
    assert value(text, REQUESTS, route="/health", method="GET", status_class="2xx") == 4000
    assert value(text, f"{HTTP_SECONDS}_count", route="/health") == 4000


def test_an_llm_request_is_counted_by_kind_and_result():
    metrics = make()
    metrics.observe_llm("say", "ok", 1.5)
    metrics.observe_llm("say", "ok", 0.1)
    metrics.observe_llm("copilot", "error", 3)
    text = metrics.render()
    assert value(text, LLM_REQUESTS, kind="say", result="ok") == 2
    assert value(text, LLM_REQUESTS, kind="copilot", result="error") == 1


def test_the_llm_duration_uses_its_own_buckets_and_skips_limited_requests():
    metrics = make()
    metrics.observe_llm("talk", "ok", 0.4)
    metrics.observe_llm("talk", "ok", 25)
    metrics.observe_llm_limited("talk")
    text = metrics.render()
    assert value(text, f"{LLM_SECONDS}_bucket", kind="talk", le="0.5") == 1
    assert value(text, f"{LLM_SECONDS}_bucket", kind="talk", le="30") == 2
    assert value(text, f"{LLM_SECONDS}_count", kind="talk") == 2
    assert value(text, LLM_REQUESTS, kind="talk", result="limited") == 1


def test_a_gauge_is_read_each_time_the_text_is_made():
    metrics = make()
    current = [3.0]
    metrics.add_gauge(
        "llm_daily_limit_remaining", "Pedidos que ainda cabem hoje.", lambda: current[0]
    )
    assert value(metrics.render(), "devaneio_llm_daily_limit_remaining") == 3
    current[0] = 2.0
    assert value(metrics.render(), "devaneio_llm_daily_limit_remaining") == 2


def test_a_source_is_not_read_when_it_is_registered():
    metrics = make()
    reads: list[str] = []

    def read() -> float:
        reads.append("lida")
        return 1

    metrics.add_gauge("accounts", "Contas.", read)
    assert reads == []
    metrics.render()
    assert reads == ["lida"]


def test_a_gauge_with_no_value_keeps_its_header_and_no_sample():
    metrics = make()
    metrics.add_gauge("llm_daily_limit_remaining", "Pedidos que ainda cabem hoje.", lambda: None)
    text = metrics.render()
    assert "# TYPE devaneio_llm_daily_limit_remaining gauge" in text.splitlines()
    assert "devaneio_llm_daily_limit_remaining" not in names(text)


def test_a_gauge_that_fails_does_not_take_the_other_metrics_down():
    metrics = make()

    def broken() -> float:
        raise OSError("banco fora do ar")

    metrics.add_gauge("accounts", "Contas.", broken)
    metrics.add_gauge("database_size_bytes", "Banco.", lambda: 7)
    text = metrics.render()
    assert "devaneio_accounts" not in names(text)
    assert value(text, "devaneio_http_connections_open") == 0
    assert value(text, "devaneio_database_size_bytes") == 7


def test_a_labelled_gauge_writes_one_sample_per_label_value():
    metrics = make()
    metrics.add_labelled_gauge("tables", "Mesas.", "state", lambda: {"open": 2, "ended": 1})
    text = metrics.render()
    assert value(text, "devaneio_tables", state="open") == 2
    assert value(text, "devaneio_tables", state="ended") == 1


def test_a_counter_registered_with_add_counter_has_the_counter_type():
    metrics = make()
    metrics.add_counter("backup_failures_total", "Falhas do backup.", lambda: 4)
    text = metrics.render()
    assert "# TYPE devaneio_backup_failures_total counter" in text.splitlines()
    assert value(text, "devaneio_backup_failures_total") == 4


def test_a_large_number_keeps_every_digit():
    metrics = make()
    metrics.add_gauge("backup_last_success_timestamp_seconds", "Quando.", lambda: 1_800_000_123.0)
    assert 1_800_000_123.0 in samples(metrics.render()).values()
