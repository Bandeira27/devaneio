"""A página de referência da API (/docs): só da própria máquina, sem rede externa, com o arquivo conferido."""

import contextlib
import hashlib
import http.client
import json
import re
import threading
import tomllib
from pathlib import Path

import pytest

from conftest import CAMPAIGN_PATH, make_storage
from devaneio.server import Catalog, TableService
from devaneio.server.http import make_server
from devaneio.server.http.openapi import render_document
from devaneio.server.static import CSP

APIDOCS = Path(__file__).resolve().parents[1] / "src" / "devaneio" / "server" / "apidocs"


class Client:
    """Cliente cru: deixa mandar `Host` e outros cabeçalhos à mão."""

    def __init__(self, port: int):
        self.port = port

    def call(self, method, path, *, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        hdrs = {"Host": f"localhost:{self.port}", **(headers or {})}
        with contextlib.suppress(BrokenPipeError, ConnectionResetError):
            connection.request(method, path, headers=hdrs)
        response = connection.getresponse()
        body = response.read()
        connection.close()
        return response.status, response.headers, body


@pytest.fixture
def client(tmp_path):
    folder = tmp_path / "campanhas"
    folder.mkdir()
    (folder / "sombra-do-vale.json").write_bytes(CAMPAIGN_PATH.read_bytes())
    service = TableService(Catalog(folder), make_storage(tmp_path / "mesas", max_tables=10))
    server = make_server("127.0.0.1", 0, service, None, None)  # sem editor: /docs não depende dele
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield Client(server.server_address[1])
    server.shutdown()
    server.server_close()


def test_the_reference_page_loads_its_scripts_from_the_server(client):
    status, headers, body = client.call("GET", "/docs")
    assert status == 200
    assert headers["Content-Type"].startswith("text/html")
    html = body.decode("utf-8")
    assert '<script src="/docs/scalar.js">' in html
    assert '<script src="/docs/docs.js">' in html


def test_the_page_and_its_scripts_carry_the_security_headers(client):
    for path in ("/docs", "/docs/scalar.js", "/docs/docs.js"):
        _status, headers, _body = client.call("GET", path)
        assert headers["Content-Security-Policy"] == CSP, path
        assert headers["X-Content-Type-Options"] == "nosniff", path


def test_the_scripts_are_served_as_javascript(client):
    for path in ("/docs/scalar.js", "/docs/docs.js"):
        status, headers, body = client.call("GET", path)
        assert status == 200, path
        assert headers["Content-Type"].startswith("text/javascript"), path
        assert body, path


def test_the_openapi_document_is_served_from_the_routes_table(client):
    status, headers, body = client.call("GET", "/docs/openapi.json")
    assert status == 200
    assert headers["Content-Type"].startswith("application/json")
    assert body.decode("utf-8") == render_document()


def test_head_answers_without_a_body(client):
    status, headers, body = client.call("HEAD", "/docs/openapi.json")
    assert status == 200
    assert int(headers["Content-Length"]) > 0
    assert body == b""


@pytest.mark.parametrize(
    "header",
    ["Forwarded", "X-Forwarded-For", "X-Forwarded-Host", "X-Forwarded-Proto", "X-Real-IP"],
)
def test_behind_a_proxy_the_reference_does_not_exist(client, header):
    for path in ("/docs", "/docs/scalar.js", "/docs/openapi.json"):
        status, _headers, body = client.call("GET", path, headers={header: "203.0.113.9"})
        assert status == 404, (header, path)
        assert json.loads(body)["error"]["code"] == "not_found"


def test_a_foreign_host_header_is_refused(client):
    status, _headers, body = client.call("GET", "/docs", headers={"Host": "evil.example"})
    assert status == 403
    assert json.loads(body)["error"]["code"] == "host_not_allowed"


@pytest.mark.parametrize(
    "path",
    [
        "/docs/NOTICE.md",
        "/docs/nao-existe.js",
        "/docs/%2e%2e/http.py",
        "/docs/../http.py",
        "/docs/.hidden.js",
        "/docs/openapi.json/extra",
    ],
)
def test_only_the_listed_files_are_served(client, path):
    status, _headers, _body = client.call("GET", path)
    assert status == 404, path


def test_other_methods_do_not_reach_the_reference(client):
    assert client.call("POST", "/docs")[0] == 404
    assert client.call("DELETE", "/docs/openapi.json")[0] == 404


def test_the_page_never_calls_another_host():
    html = (APIDOCS / "index.html").read_text(encoding="utf-8")
    config = (APIDOCS / "docs.js").read_text(encoding="utf-8")
    assert not re.search(r"https?://", html)
    assert not re.search(r"https?://", config)
    assert not re.search(r"<script(?![^>]*\bsrc=)", html), "script embutido quebraria o CSP"


def test_the_reference_turns_off_what_would_phone_home():
    config = (APIDOCS / "docs.js").read_text(encoding="utf-8")
    assert "telemetry: false" in config
    assert "agent: { disabled: true }" in config
    assert "showDeveloperTools: 'never'" in config
    assert "/docs/openapi.json" in config


def test_the_vendored_script_is_exactly_the_one_that_was_checked():
    notice = (APIDOCS / "NOTICE.md").read_text(encoding="utf-8")
    recorded = re.search(r"sha256:\s*`([0-9a-f]{64})`", notice)
    assert recorded, "o NOTICE.md precisa registrar o sha256 do scalar.js"
    actual = hashlib.sha256((APIDOCS / "scalar.js").read_bytes()).hexdigest()
    assert actual == recorded.group(1)
    assert "MIT" in notice


def test_the_reference_files_ship_with_the_package():
    pyproject = tomllib.loads(
        (Path(__file__).resolve().parents[1] / "pyproject.toml").read_text(encoding="utf-8")
    )
    patterns = pyproject["tool"]["setuptools"]["package-data"]["devaneio"]
    assert "server/apidocs/*" in patterns


def test_extra_slashes_do_not_get_around_the_guard(client):
    for path in ("//docs", "///docs/openapi.json", "/%64ocs", "//docs/scalar.js"):
        assert client.call("GET", path, headers={"X-Forwarded-For": "10.0.0.1"})[0] == 404, path
