"""O registro de métricas: contadores, histograma e o formato texto do Prometheus."""

import threading

from devaneio.server.metrics import HTTP_BUCKETS, Metrics


def make() -> Metrics:
    return Metrics(version="1.2.3", commit="abc1234")


def lines(metrics: Metrics) -> list[str]:
    return metrics.render().splitlines()


def test_a_request_is_counted_by_route_method_and_status_class():
    metrics = make()
    metrics.observe_request("/health", "GET", 200, 0.01)
    metrics.observe_request("/health", "GET", 204, 0.01)
    metrics.observe_request("/health", "GET", 503, 0.01)
    found = lines(metrics)
    assert (
        'devaneio_http_requests_total{route="/health",method="GET",status_class="2xx"} 2' in found
    )
    assert (
        'devaneio_http_requests_total{route="/health",method="GET",status_class="5xx"} 1' in found
    )


def test_the_duration_histogram_is_cumulative_with_sum_and_count():
    metrics = make()
    metrics.observe_request("/health", "GET", 200, 0.004)
    metrics.observe_request("/health", "GET", 200, 0.3)
    found = lines(metrics)
    name = "devaneio_http_request_duration_seconds"
    assert f'{name}_bucket{{route="/health",le="0.005"}} 1' in found
    assert f'{name}_bucket{{route="/health",le="0.25"}} 1' in found
    assert f'{name}_bucket{{route="/health",le="0.5"}} 2' in found
    assert f'{name}_bucket{{route="/health",le="+Inf"}} 2' in found
    assert f'{name}_count{{route="/health"}} 2' in found
    assert f'{name}_sum{{route="/health"}} 0.304' in found


def test_the_http_buckets_are_the_ones_in_the_contract():
    assert HTTP_BUCKETS == (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10)


def test_a_method_outside_the_known_set_is_labelled_other():
    metrics = make()
    metrics.observe_request("unknown", "BREW", 405, 0.001)
    assert (
        'devaneio_http_requests_total{route="unknown",method="OTHER",status_class="4xx"} 1'
        in lines(metrics)
    )


def test_connections_open_is_a_gauge_that_goes_up_and_down():
    metrics = make()
    metrics.connection_opened()
    metrics.connection_opened()
    metrics.connection_closed()
    assert "devaneio_http_connections_open 1" in lines(metrics)


def test_rejected_connections_are_counted():
    metrics = make()
    metrics.connection_rejected()
    metrics.connection_rejected()
    assert "devaneio_http_connections_rejected_total 2" in lines(metrics)


def test_build_info_carries_version_and_commit_with_value_one():
    assert 'devaneio_build_info{version="1.2.3",commit="abc1234"} 1' in lines(make())


def test_each_metric_has_help_and_type_before_its_samples():
    found = lines(make())
    assert "# TYPE devaneio_http_requests_total counter" in found
    assert "# TYPE devaneio_http_request_duration_seconds histogram" in found
    assert "# TYPE devaneio_http_connections_open gauge" in found
    assert any(line.startswith("# HELP devaneio_http_requests_total ") for line in found)


def test_a_label_value_with_quotes_or_newlines_cannot_break_the_format():
    metrics = make()
    metrics.observe_request('a"b\nc', "GET", 200, 0.001)
    assert all(line.count("\n") == 0 for line in lines(metrics))
    assert 'route="a\\"b\\nc"' in metrics.render()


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
    assert (
        'devaneio_http_requests_total{route="/health",method="GET",status_class="2xx"} 4000'
        in lines(metrics)
    )


def test_an_llm_request_is_counted_by_kind_and_result():
    metrics = make()
    metrics.observe_llm("say", "ok", 1.5)
    metrics.observe_llm("say", "ok", 0.1)
    metrics.observe_llm("copilot", "error", 3)
    found = lines(metrics)
    assert 'devaneio_llm_requests_total{kind="say",result="ok"} 2' in found
    assert 'devaneio_llm_requests_total{kind="copilot",result="error"} 1' in found


def test_the_llm_duration_uses_its_own_buckets_and_skips_limited_requests():
    metrics = make()
    metrics.observe_llm("talk", "ok", 0.4)
    metrics.observe_llm("talk", "ok", 25)
    metrics.observe_llm_limited("talk")
    found = lines(metrics)
    name = "devaneio_llm_request_duration_seconds"
    assert f'{name}_bucket{{kind="talk",le="0.5"}} 1' in found
    assert f'{name}_bucket{{kind="talk",le="30"}} 2' in found
    assert f'{name}_count{{kind="talk"}} 2' in found
    assert 'devaneio_llm_requests_total{kind="talk",result="limited"} 1' in found


def test_a_gauge_is_read_each_time_the_text_is_made():
    metrics = make()
    value = [3.0]
    metrics.add_gauge(
        "llm_daily_limit_remaining", "Pedidos que ainda cabem hoje.", lambda: value[0]
    )
    assert "devaneio_llm_daily_limit_remaining 3" in lines(metrics)
    value[0] = 2.0
    assert "devaneio_llm_daily_limit_remaining 2" in lines(metrics)


def test_a_gauge_with_no_value_keeps_its_header_and_no_sample():
    metrics = make()
    metrics.add_gauge("llm_daily_limit_remaining", "Pedidos que ainda cabem hoje.", lambda: None)
    found = lines(metrics)
    assert "# TYPE devaneio_llm_daily_limit_remaining gauge" in found
    assert not any(line.startswith("devaneio_llm_daily_limit_remaining") for line in found)


def test_a_gauge_that_fails_does_not_take_the_other_metrics_down():
    metrics = make()

    def broken() -> float:
        raise OSError("banco fora do ar")

    metrics.add_gauge("accounts", "Contas.", broken)
    found = lines(metrics)
    assert not any(line.startswith("devaneio_accounts") for line in found)
    assert "devaneio_http_connections_open 0" in found


def test_a_labelled_gauge_writes_one_sample_per_label_value():
    metrics = make()
    metrics.add_labelled_gauge("tables", "Mesas.", "state", lambda: {"open": 2, "ended": 1})
    found = lines(metrics)
    assert 'devaneio_tables{state="open"} 2' in found
    assert 'devaneio_tables{state="ended"} 1' in found


def test_a_counter_registered_with_add_counter_has_the_counter_type():
    metrics = make()
    metrics.add_counter("backup_failures_total", "Falhas do backup.", lambda: 4)
    found = lines(metrics)
    assert "# TYPE devaneio_backup_failures_total counter" in found
    assert "devaneio_backup_failures_total 4" in found
