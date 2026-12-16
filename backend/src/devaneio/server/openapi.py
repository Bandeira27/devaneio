"""O documento OpenAPI da API HTTP.

As rotas vêm de ``routes`` (a mesma tabela que o roteador usa) e os corpos, dos modelos Pydantic: nada é
escrito duas vezes. ``export_schema`` o grava em ``contract/openapi.json`` e o servidor o entrega à página
de referência (``/docs``).
"""

from __future__ import annotations

import json
from functools import cache
from typing import Any

from pydantic import BaseModel
from pydantic.json_schema import JsonSchemaMode, models_json_schema

from devaneio.schema.json_schema import NoFieldTitles

from .models import ErrorResponse
from .route_types import Endpoint, Failure, ListOf, OneOf
from .routes import ENDPOINTS

# Sobe quando uma mudança na API quebrar quem a usa; não acompanha a versão do pacote.
API_VERSION = "1"
OPENAPI_FILE = "openapi.json"

_PATH_PARAMS = {
    "table_id": "Id da mesa.",
    "character_id": "Id do personagem.",
    "library_id": "Id do personagem na biblioteca da conta.",
    "npc_id": "Id do NPC.",
    "campaign_id": "Id da campanha.",
    "system_id": "Id do sistema de regras.",
    "session_id": "Id da sessão (um aparelho conectado).",
    "account_id": "Id da conta da outra pessoa (como a lista de amigos o devolve).",
}
_TAGS = {
    "Conta": "Conta de usuário: entrar de qualquer navegador, aparelhos, senha e recuperação. Só em conexão segura.",
    "Catálogo": "As campanhas que o servidor oferece.",
    "Mesa": "Criar, entrar e ler a mesa.",
    "Jogo": "Jogar: comandos, texto livre, eventos e chat.",
    "Anfitrião": "O que só o anfitrião da mesa faz.",
    "Editor: campanhas": "Escrever e validar campanhas. Só atende a própria máquina.",
    "Editor: mesas": "Arquivar, restaurar e acompanhar as mesas de uma campanha. Só atende a própria máquina.",
    "Editor: sistemas de regras": "Os sistemas de regras disponíveis. Só atende a própria máquina.",
    "Editor: mestre de IA": "Configurar o LLM do servidor. Só atende a própria máquina.",
    "Editor: contas": "Quem pode criar conta neste servidor. Só atende a própria máquina.",
}
_ACCESS_NOTES = {
    "public": "",
    "bearer": "Precisa do token de quem está na mesa (jogador ou anfitrião).",
    "host": "Só o anfitrião da mesa; precisa do token dele.",
    "account": "Precisa da sessão da conta (cookie `HttpOnly`) e, nos pedidos que mudam algo, do cabeçalho `X-Devaneio: 1`.",
    "local": (
        "Só atende a própria máquina (localhost): fora dela, ou com o servidor sem editor, "
        "a resposta é 404."
    ),
}
_ERROR_REF = {"$ref": "#/components/schemas/ErrorResponse"}


def _models(endpoint: Endpoint) -> list[type[BaseModel]]:
    match endpoint.response:
        case ListOf(item):
            return [item]
        case OneOf(options):
            return list(options)
        case model:
            return [model]


def _schema_inputs() -> list[tuple[type[BaseModel], JsonSchemaMode]]:
    """Os modelos do documento, cada um no modo certo: o que entra em ``validation``, o que sai em ``serialization``."""
    inputs: list[tuple[type[BaseModel], JsonSchemaMode]] = [(ErrorResponse, "serialization")]
    for endpoint in ENDPOINTS:
        if endpoint.request is not None:
            inputs.append((endpoint.request, "validation"))
        inputs.extend((model, "serialization") for model in _models(endpoint))
    return list(dict.fromkeys(inputs))


def _body_schema(endpoint: Endpoint, refs: dict[Any, dict[str, Any]]) -> dict[str, Any]:
    def ref(model: type[BaseModel]) -> dict[str, Any]:
        return refs[(model, "serialization")]

    match endpoint.response:
        case ListOf(item):
            return {"type": "array", "items": ref(item)}
        case OneOf(options):
            return {"anyOf": [ref(option) for option in options]}
        case model:
            return ref(model)


def _failures(endpoint: Endpoint) -> list[Failure]:
    """Os erros da rota, mais os que a guarda de acesso pode dar a qualquer rota do mesmo tipo."""
    failures = [
        *endpoint.failures,
        Failure(500, "`internal`: erro interno"),
        Failure(503, "`busy`: o banco seguiu ocupado; tente de novo (`Retry-After`)"),
    ]
    if endpoint.access in ("bearer", "host"):
        failures.append(Failure(401, "`unauthorized`: token ausente ou inválido"))
    if endpoint.request is not None:  # o corpo passa por ``_read_json``
        failures += [
            Failure(408, "`request_timeout`: o corpo não chegou inteiro"),
            Failure(411, "`length_required`: falta o `Content-Length`"),
            Failure(413, "`payload_too_large`: corpo acima do limite"),
            Failure(
                415, "`unsupported_media_type`: o `Content-Type` precisa ser `application/json`"
            ),
        ]
    if endpoint.access == "local":
        failures.append(
            Failure(403, "`host_not_allowed` ou `origin_not_allowed`: a guarda do editor recusou")
        )
    return failures


def _error_responses(endpoint: Endpoint) -> dict[str, Any]:
    """Um item por código de status: os motivos do mesmo código se juntam, como o OpenAPI pede."""
    reasons: dict[int, list[str]] = {}
    for failure in _failures(endpoint):
        reasons.setdefault(failure.status, []).append(failure.meaning)
    return {
        str(status): {
            "description": "; ".join(meanings),
            "content": {"application/json": {"schema": _ERROR_REF}},
        }
        for status, meanings in sorted(reasons.items())
    }


def _parameters(endpoint: Endpoint) -> list[dict[str, Any]]:
    parameters: list[dict[str, Any]] = [
        {
            "name": name,
            "in": "path",
            "required": True,
            "description": _PATH_PARAMS[name],
            "schema": {"type": "string"},
        }
        for name in _path_names(endpoint.path)
    ]
    for query in endpoint.query:
        schema: dict[str, Any] = {"type": "integer", "minimum": query.minimum}
        if query.maximum is not None:
            schema["maximum"] = query.maximum
        parameters.append(
            {"name": query.name, "in": "query", "description": query.description, "schema": schema}
        )
    return parameters


def _path_names(path: str) -> list[str]:
    return [part[1:-1] for part in path.split("/") if part.startswith("{")]


def _operation(endpoint: Endpoint, refs: dict[Any, dict[str, Any]]) -> dict[str, Any]:
    description = " ".join(
        text for text in (endpoint.notes, _ACCESS_NOTES[endpoint.access]) if text
    )
    operation: dict[str, Any] = {
        "operationId": endpoint.handler.lstrip("_"),
        "tags": [endpoint.tag],
        "summary": endpoint.summary,
        "description": description,
        "parameters": _parameters(endpoint),
    }
    if endpoint.access in ("bearer", "host"):
        operation["security"] = [{"bearer": []}]
    if endpoint.request is not None:
        operation["requestBody"] = {
            "required": True,
            "content": {"application/json": {"schema": refs[(endpoint.request, "validation")]}},
        }
    success = {
        str(endpoint.status): {
            "description": "Criado." if endpoint.status == 201 else "Sucesso.",
            "content": {"application/json": {"schema": _body_schema(endpoint, refs)}},
        }
    }
    operation["responses"] = success | _error_responses(endpoint)
    return operation


def build_document() -> dict[str, Any]:
    """O documento OpenAPI 3.1 de todas as rotas de ``ENDPOINTS``."""
    refs, definitions = models_json_schema(
        _schema_inputs(),
        ref_template="#/components/schemas/{model}",
        schema_generator=NoFieldTitles,
    )
    paths: dict[str, dict[str, Any]] = {}
    for endpoint in ENDPOINTS:
        paths.setdefault(endpoint.path, {})[endpoint.method.lower()] = _operation(endpoint, refs)
    return {
        "openapi": "3.1.0",
        "info": {
            "title": "API HTTP do Devaneio",
            "version": API_VERSION,
            "description": (
                "A API da mesa de RPG com mestre de IA: criar e entrar na mesa, jogar, acompanhar "
                "(long-poll) e, só na máquina do servidor, o editor. Erros vêm como "
                '`{"error": {"code", "message"}}`.'
            ),
        },
        "tags": [{"name": name, "description": text} for name, text in _TAGS.items()],
        "paths": paths,
        "components": {
            "securitySchemes": {
                "bearer": {
                    "type": "http",
                    "scheme": "bearer",
                    "description": "O token que a mesa devolve ao criar (anfitrião) ou entrar (jogador).",
                }
            },
            "schemas": definitions["$defs"],
        },
    }


def render_document() -> str:
    """O documento, pronto para gravar em arquivo."""
    return json.dumps(build_document(), indent=2, ensure_ascii=False) + "\n"


@cache
def document_bytes() -> bytes:
    """O documento em bytes, montado uma vez: as rotas e os modelos não mudam com o servidor de pé."""
    return render_document().encode("utf-8")
