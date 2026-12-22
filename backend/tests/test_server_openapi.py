import ast
import inspect
import json
import re
from pathlib import Path

import pytest

from devaneio.export_schema import DEFAULT_OUT
from devaneio.server.http import Handler
from devaneio.server.openapi import build_document, render_document
from devaneio.server.routes import ENDPOINTS

REGENERATE = "contract/openapi.json desatualizado: rode `python -m devaneio.export_schema`"
PATH_PARAM = re.compile(r"\{(\w+)\}")


@pytest.fixture(scope="module")
def document():
    return build_document()


def resolve(document, ref):
    """Segue um ``$ref`` local (``#/components/schemas/X``) até o schema."""
    node = document
    for part in ref.removeprefix("#/").split("/"):
        node = node[part]
    return node


def refs_in(node):
    """Todos os ``$ref`` de um trecho do documento."""
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "$ref":
                yield value
            else:
                yield from refs_in(value)
    elif isinstance(node, list):
        for item in node:
            yield from refs_in(item)


def operation(document, endpoint):
    return document["paths"][endpoint.path][endpoint.method.lower()]


def test_the_router_serves_exactly_the_declared_endpoints():
    declared = {(e.method, e.handler) for e in ENDPOINTS}
    served = {(method, handler.__name__) for method, _pattern, handler in Handler.ROUTES}
    assert served == declared
    assert len(Handler.ROUTES) == len(ENDPOINTS)


def route_methods():
    """Os métodos de ``Handler`` (e da parte de conta que ele herda) que atendem rota: os que devolvem ``(status, corpo)``."""
    return {
        name
        for name, method in inspect.getmembers(Handler)
        if inspect.isfunction(method)
        and inspect.signature(method).return_annotation == "tuple[int, Payload]"
    }


def test_no_route_method_is_left_out_of_the_table():
    # Um método novo que ninguém listou em routes.py não seria servido nem documentado.
    assert route_methods() == {e.handler for e in ENDPOINTS}


def test_every_declared_route_is_unique():
    keys = [(e.method, e.path) for e in ENDPOINTS]
    assert len(keys) == len(set(keys))


def test_a_path_parameter_matches_one_segment_only():
    by_handler = {handler.__name__: pattern for _m, pattern, handler in Handler.ROUTES}
    pattern = by_handler["_get_table"]
    assert pattern.match("/tables/abc")
    assert not pattern.match("/tables/abc/extra")
    assert not pattern.match("/tables/")


def test_the_document_has_every_endpoint(document):
    for endpoint in ENDPOINTS:
        assert endpoint.method.lower() in document["paths"][endpoint.path]


def test_every_ref_resolves(document):
    refs = set(refs_in(document))
    assert refs
    for ref in refs:
        assert resolve(document, ref) is not None


def test_every_path_parameter_is_declared_as_required_path_parameter(document):
    for endpoint in ENDPOINTS:
        declared = {
            p["name"]: p for p in operation(document, endpoint)["parameters"] if p["in"] == "path"
        }
        assert set(declared) == set(PATH_PARAM.findall(endpoint.path))
        assert all(p["required"] for p in declared.values())


def test_player_routes_ask_for_a_bearer_token_and_open_routes_do_not(document):
    for endpoint in ENDPOINTS:
        security = operation(document, endpoint).get("security")
        if endpoint.access in ("bearer", "host"):
            assert security == [{"bearer": []}], endpoint.path
        else:
            assert not security, endpoint.path


def test_host_only_and_local_only_routes_say_so(document):
    for endpoint in ENDPOINTS:
        text = operation(document, endpoint)["description"]
        if endpoint.access == "host":
            assert "anfitrião" in text, endpoint.path
        if endpoint.access == "local":
            assert "própria máquina" in text, endpoint.path


def test_request_body_points_at_the_declared_model(document):
    for endpoint in ENDPOINTS:
        body = operation(document, endpoint).get("requestBody")
        if endpoint.request is None:
            assert body is None, endpoint.path
            continue
        schema = body["content"]["application/json"]["schema"]
        assert body["required"] is True
        assert resolve(document, schema["$ref"])["title"] == endpoint.request.__name__


def test_the_success_status_is_documented_with_a_body(document):
    for endpoint in ENDPOINTS:
        response = operation(document, endpoint)["responses"][str(endpoint.status)]
        assert response["content"]["application/json"]["schema"], endpoint.path


def test_errors_use_the_error_envelope(document):
    for endpoint in ENDPOINTS:
        errors = {
            code: response
            for code, response in operation(document, endpoint)["responses"].items()
            if code != str(endpoint.status)
        }
        assert errors, endpoint.path
        for response in errors.values():
            schema = response["content"]["application/json"]["schema"]
            assert schema == {"$ref": "#/components/schemas/ErrorResponse"}


def test_the_long_poll_documents_its_query_parameters(document):
    events = next(e for e in ENDPOINTS if e.handler == "_get_events")
    query = {p["name"]: p for p in operation(document, events)["parameters"] if p["in"] == "query"}
    assert set(query) == {
        "since",
        "since_talk",
        "since_chat",
        "since_speaking",
        "since_draft",
        "wait",
    }
    assert query["wait"]["schema"]["maximum"] == 30


def test_every_route_documents_the_errors_that_any_route_can_give(document):
    for endpoint in ENDPOINTS:
        responses = operation(document, endpoint)["responses"]
        assert "500" in responses, endpoint.path
        assert "503" in responses, endpoint.path


def test_committed_openapi_matches_the_routes_and_models():
    path = DEFAULT_OUT / "openapi.json"
    assert path.exists(), REGENERATE
    assert path.read_text(encoding="utf-8") == render_document(), REGENERATE


def test_rendered_document_is_valid_json_with_the_declared_version():
    parsed = json.loads(render_document())
    assert parsed["openapi"] == "3.1.0"
    assert parsed["info"]["title"]


SERVER_SOURCE = Path(__file__).resolve().parents[1] / "src" / "devaneio" / "server"


def raised_failures():
    """Os pares ``(status, código)`` de todo ``ApiFailure(status, "código", ...)`` escrito no servidor.

    Só enxerga o que está literal na chamada: um código que chega por variável ou tupla (como o da política
    de fases) não aparece aqui, então este teste é um piso, não a prova de que tudo está documentado.
    """
    found = set()
    for path in sorted(SERVER_SOURCE.glob("*.py")):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if not (isinstance(node, ast.Call) and getattr(node.func, "id", "") == "ApiFailure"):
                continue
            status, code = node.args[:2]
            if isinstance(status, ast.Constant) and isinstance(code, ast.Constant):
                found.add((status.value, code.value))
    # 405 é do despacho (o método não vale para o caminho), não de uma operação: nenhuma rota o cita.
    found = {pair for pair in found if pair[0] != 405}
    return found


def documented_failures(document):
    """Os pares ``(status, código)`` que alguma rota do documento cita, com o código entre crases."""
    found = set()
    for item in document["paths"].values():
        for operation in item.values():
            for status, response in operation["responses"].items():
                for code in re.findall(r"`([a-z_]+)`", response["description"]):
                    found.add((int(status), code))
    return found


def test_every_error_the_server_raises_is_documented_on_some_route(document):
    # O ponto frágil da tabela: os erros são escritos à mão. Código novo no servidor sem uma
    # linha em routes.py deixa a referência da API mentindo.
    missing = sorted(raised_failures() - documented_failures(document))
    assert missing == [], f"erros que o servidor levanta e nenhuma rota documenta: {missing}"
