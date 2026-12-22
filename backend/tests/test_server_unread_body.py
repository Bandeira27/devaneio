"""Corpo que o servidor não leu nunca vira o pedido seguinte (request smuggling).

Atrás de um proxy que reaproveita conexões, um pedido escondido no corpo chegaria sem cabeçalhos de
encaminhamento (passando por "desta máquina") e a resposta dele cairia no pedido de outra pessoa.
"""

import socket
import threading

import pytest

from conftest import CAMPAIGN_PATH, make_storage
from devaneio.server import Catalog, TableService
from devaneio.server.http import make_server

NEW_TABLE = b'{"campaign_id":"sombra-do-vale","host_name":"Intruso"}'
HIDDEN = (
    b"POST /tables HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\n"
    b"Content-Length: %d\r\n\r\n%s" % (len(NEW_TABLE), NEW_TABLE)
)


@pytest.fixture
def service(tmp_path):
    return TableService(
        Catalog(CAMPAIGN_PATH.parent), make_storage(tmp_path / "mesas", max_tables=5)
    )


@pytest.fixture
def port(service):
    server = make_server("127.0.0.1", 0, service)
    thread = threading.Thread(target=lambda: server.serve_forever(poll_interval=0.02), daemon=True)
    thread.start()
    try:
        yield server.server_address[1]
    finally:
        server.shutdown()
        server.server_close()


def exchange(port, request):
    """Manda os bytes numa conexão e devolve tudo o que voltar até ela fechar ou calar."""
    received = b""
    with socket.create_connection(("127.0.0.1", port), timeout=1) as conn:
        conn.sendall(request)
        try:
            while chunk := conn.recv(65536):
                received += chunk
        except (TimeoutError, ConnectionResetError):
            pass
    return received


def request(port, line, *headers, body=b""):
    head = [line, f"Host: 127.0.0.1:{port}", *headers]
    return "\r\n".join(head).encode("latin-1") + b"\r\n\r\n" + body


@pytest.mark.parametrize(
    "line",
    [
        "GET /campaigns HTTP/1.1",  # sucesso
        "GET /nada HTTP/1.1",  # 404
        "GET /tables/0000000000000000 HTTP/1.1",  # erro depois da rota
        "HEAD /campaigns HTTP/1.1",
        "OPTIONS /campaigns HTTP/1.1",
    ],
)
def test_a_body_nobody_read_is_not_the_next_request(port, service, line):
    received = exchange(port, request(port, line, f"Content-Length: {len(HIDDEN)}", body=HIDDEN))

    assert received.count(b"HTTP/1.1 ") == 1
    assert b"Connection: close" in received
    assert service.storage.count() == 0


@pytest.mark.parametrize(
    "header",
    [
        "Transfer-Encoding: chunked",
        "Content-Length : 200",  # nome inválido: a stdlib para de ler os cabeçalhos aqui
        "Transfer-Encoding: \r\nTransfer-Encoding: chunked",  # o primeiro, vazio, esconde o segundo
        "X-A: a\r\r\nContent-Length: 200",  # CR solto: a stdlib encerra os cabeçalhos sem acusar defeito
        "Content-Length: \xa00",  # espaço que não é do HTTP: não vale como zero
    ],
)
def test_a_body_declared_in_another_way_is_not_the_next_request(port, service, header):
    received = exchange(port, request(port, "GET /campaigns HTTP/1.1", header, body=HIDDEN))

    assert received.count(b"HTTP/1.1 ") == 1
    assert service.storage.count() == 0


@pytest.mark.parametrize("headers", [(), ("Content-Length: 0",)])
def test_a_request_without_a_body_keeps_the_connection(port, headers):
    one = request(port, "GET /campaigns HTTP/1.1", *headers)

    received = exchange(port, one + one)

    assert received.count(b"HTTP/1.1 200") == 2
    assert b"Connection: close" not in received
