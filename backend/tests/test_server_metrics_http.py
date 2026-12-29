"""A telemetria no ar: o listener de métricas só em loopback e o que o servidor da API conta nele."""

import http.client
import socket
import threading
import time

import pytest

from conftest import CAMPAIGN_PATH, make_storage
from devaneio.server import Catalog, TableService
from devaneio.server.http import make_server
from devaneio.server.metrics import Metrics
from devaneio.server.metrics_http import make_metrics_server
from prometheus_text import value

REAL_TABLE_ID = "mesa-9f3a"


def start(server):
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def fetch(port, path, method="GET"):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        connection.request(method, path)
        answer = connection.getresponse()
        return answer.status, dict(answer.getheaders()), answer.read().decode()
    finally:
        connection.close()


@pytest.fixture
def stack(tmp_path):
    """Servidor da API com métricas ligadas, mais o listener de métricas; devolve (api, metricas, porta_metricas)."""
    made = []

    def build(max_connections=0):
        service = TableService(
            Catalog(CAMPAIGN_PATH.parent), make_storage(tmp_path / "d", max_tables=3)
        )
        metrics = Metrics(version="9.9.9", commit="deadbee")
        api = start(
            make_server("127.0.0.1", 0, service, max_connections=max_connections, metrics=metrics)
        )
        listener = start(make_metrics_server(0, metrics))
        made.extend([api, listener])
        return api, metrics, listener.server_address[1]

    yield build
    for server in made:
        server.shutdown()
        server.server_close()


def test_the_metrics_listener_binds_only_to_loopback(stack):
    metrics = Metrics(version="1", commit="x")
    listener = make_metrics_server(0, metrics)
    try:
        assert listener.server_address[0] == "127.0.0.1"
    finally:
        listener.server_close()


def test_metrics_answers_in_prometheus_text(stack):
    _, _, port = stack()
    status, headers, body = fetch(port, "/metrics")
    assert status == 200
    assert headers["Content-Type"] == "text/plain; version=0.0.4; charset=utf-8"
    assert value(body, "devaneio_build_info", version="9.9.9", commit="deadbee") == 1


def test_the_metrics_listener_serves_nothing_but_get_metrics(stack):
    _, _, port = stack()
    assert fetch(port, "/health")[0] == 404
    assert fetch(port, "/")[0] == 404
    assert fetch(port, "/metrics", method="POST")[0] == 405
    assert fetch(port, "/metrics?x=1")[0] == 200


def test_api_requests_are_counted_by_route_pattern(stack):
    api, _, port = stack()
    api_port = api.server_address[1]
    assert fetch(api_port, "/health")[0] == 200
    body = fetch(port, "/metrics")[2]
    assert (
        value(
            body, "devaneio_http_requests_total", route="/health", method="GET", status_class="2xx"
        )
        == 1
    )
    assert value(body, "devaneio_http_request_duration_seconds_count", route="/health") == 1


def test_the_real_path_never_reaches_the_labels(stack):
    api, _, port = stack()
    fetch(api.server_address[1], f"/tables/{REAL_TABLE_ID}")
    body = fetch(port, "/metrics")[2]
    assert 'route="/tables/{table_id}"' in body
    assert REAL_TABLE_ID not in body


def test_a_path_with_no_route_is_counted_as_unknown(stack):
    api, _, port = stack()
    fetch(api.server_address[1], "/caminho/que/ninguem/tem")
    body = fetch(port, "/metrics")[2]
    assert (
        value(
            body, "devaneio_http_requests_total", route="unknown", method="GET", status_class="4xx"
        )
        == 1
    )
    assert "caminho" not in body


def test_a_rejected_connection_is_counted_and_open_connections_are_tracked(stack):
    api, _, port = stack(max_connections=1)
    api_port = api.server_address[1]
    holder = socket.create_connection(("127.0.0.1", api_port), timeout=5)
    try:
        time.sleep(0.2)
        with socket.create_connection(("127.0.0.1", api_port), timeout=5) as refused:
            refused.sendall(b"GET /health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n")
            assert refused.recv(64).startswith(b"HTTP/1.1 503")
        body = fetch(port, "/metrics")[2]
        assert value(body, "devaneio_http_connections_rejected_total") == 1
        assert value(body, "devaneio_http_connections_open") == 1
    finally:
        holder.close()


def test_the_server_without_metrics_still_answers(tmp_path):
    service = TableService(
        Catalog(CAMPAIGN_PATH.parent), make_storage(tmp_path / "d", max_tables=3)
    )
    server = start(make_server("127.0.0.1", 0, service))
    try:
        assert fetch(server.server_address[1], "/health")[0] == 200
    finally:
        server.shutdown()
        server.server_close()
