import ast
import importlib
import json
import pkgutil
import re
from pathlib import Path

import pytest
from fastapi import APIRouter

from devaneio.export_schema import DEFAULT_OUT
from devaneio.server.http import routes
from devaneio.server.http.openapi import api_routes, build_document, render_document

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


ROUTES = list(api_routes())


def operation(document, route):
    (method,) = route.methods
    return document["paths"][route.path][method.lower()]


def success(route):
    return str(route.status_code or 200)


def test_every_route_is_unique_and_titled(document):
    keys = [(route.path, *route.methods) for route in ROUTES]
    assert len(keys) == len(set(keys))
    assert all(operation(document, route)["summary"] for route in ROUTES)


def test_the_document_has_exactly_the_served_routes(document):
    documented = sum(len(operations) for operations in document["paths"].values())
    assert documented == len(ROUTES)


def test_no_group_of_routes_is_left_out():
    # Um ``router(...)`` novo fora de ``ROUTERS`` não seria servido nem documentado, sem nenhum erro.
    modules = [
        importlib.import_module(m.name)
        for m in pkgutil.iter_modules(routes.__path__, "devaneio.server.http.routes.")
    ]
    groups = [g for m in modules for g in vars(m).values() if isinstance(g, APIRouter)]
    assert groups
    assert {id(group) for group in groups} == {id(group) for group in routes.ROUTERS}


def test_every_ref_resolves(document):
    refs = set(refs_in(document))
    assert refs
    for ref in refs:
        assert resolve(document, ref) is not None


def test_every_path_parameter_is_declared_as_required_path_parameter(document):
    for route in ROUTES:
        declared = {
            p["name"]: p
            for p in operation(document, route).get("parameters", [])
            if p["in"] == "path"
        }
        assert set(declared) == set(PATH_PARAM.findall(route.path))
        assert all(p["required"] for p in declared.values())


def test_player_routes_ask_for_a_bearer_token_and_open_routes_do_not(document):
    for route in ROUTES:
        security = operation(document, route).get("security")
        if route.access in ("bearer", "host"):
            assert security == [{"bearer": []}], route.path
        else:
            assert not security, route.path


def test_host_only_and_local_only_routes_say_so(document):
    for route in ROUTES:
        text = operation(document, route)["description"]
        if route.access == "host":
            assert "anfitrião" in text, route.path
        if route.access == "local":
            assert "própria máquina" in text, route.path


def test_request_body_points_at_the_declared_model(document):
    for route in ROUTES:
        body = operation(document, route).get("requestBody")
        if route.body_field is None:
            assert body is None, route.path
            continue
        schema = body["content"]["application/json"]["schema"]
        assert body["required"] is True
        assert (
            resolve(document, schema["$ref"])["title"]
            == route.body_field.field_info.annotation.__name__
        )


def test_the_success_status_is_documented_with_a_body(document):
    for route in ROUTES:
        response = operation(document, route)["responses"][success(route)]
        assert response["content"]["application/json"]["schema"], route.path


def test_errors_use_the_error_envelope(document):
    for route in ROUTES:
        errors = {
            code: response
            for code, response in operation(document, route)["responses"].items()
            if code != success(route)
        }
        assert errors, route.path
        for response in errors.values():
            schema = response["content"]["application/json"]["schema"]
            assert schema == {"$ref": "#/components/schemas/ErrorResponse"}


def test_the_long_poll_documents_its_query_parameters(document):
    events = next(route for route in ROUTES if route.name == "get_events")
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
    for route in ROUTES:
        responses = operation(document, route)["responses"]
        assert "500" in responses, route.path
        assert "503" in responses, route.path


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
    for path in sorted(SERVER_SOURCE.rglob("*.py")):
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
    # linha no ``fails(...)`` da rota deixa a referência da API mentindo.
    missing = sorted(raised_failures() - documented_failures(document))
    assert missing == [], f"erros que o servidor levanta e nenhuma rota documenta: {missing}"
