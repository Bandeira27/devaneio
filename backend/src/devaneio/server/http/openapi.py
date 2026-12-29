"""O documento OpenAPI da API: o que o FastAPI gera das rotas, com o título, o acesso e os erros de cada uma.

O título e as notas de uma rota são a docstring dela. ``export_schema`` grava o documento em ``contract/openapi.json`` e
o servidor o entrega à página de referência (``/docs``).
"""

from __future__ import annotations

import inspect
import json
from collections.abc import Iterator
from functools import cache
from typing import Any

from fastapi.openapi.utils import get_openapi

from .body import Access, GuardedRoute
from .routes import ROUTERS
from .routes.failures import Failure

# Sobe quando uma mudança na API quebrar quem a usa; não acompanha a versão do pacote.
API_VERSION = "1"
OPENAPI_FILE = "openapi.json"

_DESCRIPTION = (
    "A API da mesa de RPG com mestre de IA: criar e entrar na mesa, jogar, acompanhar "
    "(long-poll) e, só na máquina do servidor, o editor. Erros vêm como "
    '`{"error": {"code", "message"}}`.'
)
_TAGS = {
    "Conta": "Conta de usuário: entrar de qualquer navegador, aparelhos, senha e recuperação. Só em conexão segura.",
    "Servidor": "Se o servidor está de pé, para quem o supervisiona.",
    "Catálogo": "As campanhas que o servidor oferece.",
    "Mesa": "Criar, entrar e ler a mesa.",
    "Jogo": "Jogar: comandos, texto livre, eventos e chat.",
    "Anfitrião": "O que só o anfitrião da mesa faz.",
    "Editor: campanhas": "Escrever e validar campanhas. Só atende a própria máquina.",
    "Editor: rascunhos": "Guardar o que se escreve de uma campanha antes de finalizá-la. Só atende a própria máquina.",
    "Editor: mesas": "Arquivar, restaurar e acompanhar as mesas de uma campanha. Só atende a própria máquina.",
    "Editor: sistemas de regras": "Os sistemas de regras disponíveis. Só atende a própria máquina.",
    "Editor: mestre de IA": "Configurar o LLM do servidor. Só atende a própria máquina.",
}
_ACCESS_NOTES: dict[Access, str] = {
    "public": "",
    "bearer": "Precisa do token de quem está na mesa (jogador ou anfitrião).",
    "host": "Só o anfitrião da mesa; precisa do token dele.",
    "account": "Precisa da sessão da conta (cookie `HttpOnly`) e, nos pedidos que mudam algo, do cabeçalho `X-Devaneio: 1`.",
    "local": (
        "Só atende a própria máquina (localhost): fora dela, ou com o servidor sem editor, "
        "a resposta é 404."
    ),
}
_ANY = (
    Failure(500, "`internal`: erro interno"),
    Failure(503, "`busy`: o banco seguiu ocupado; tente de novo (`Retry-After`)"),
)
_WITH_TOKEN = (Failure(401, "`unauthorized`: token ausente ou inválido"),)
_WITH_BODY = (
    Failure(408, "`request_timeout`: o corpo não chegou inteiro"),
    Failure(411, "`length_required`: falta o `Content-Length`"),
    Failure(413, "`payload_too_large`: corpo acima do limite"),
    Failure(415, "`unsupported_media_type`: o `Content-Type` precisa ser `application/json`"),
)
_LOCAL = (Failure(403, "`host_not_allowed` ou `origin_not_allowed`: a guarda do editor recusou"),)
_ERROR_BODY = {"application/json": {"schema": {"$ref": "#/components/schemas/ErrorResponse"}}}
_FASTAPI_ERRORS = ("HTTPValidationError", "ValidationError")  # aqui a validação falha com 400


def api_routes() -> Iterator[GuardedRoute]:
    """As rotas da API, na ordem da referência."""
    for router in ROUTERS:
        for route in router.routes:
            assert isinstance(route, GuardedRoute)  # noqa: S101 — ``common.router`` só cria deste tipo
            yield route


def build_document() -> dict[str, Any]:
    """O documento OpenAPI 3.1 de todas as rotas."""
    routes = list(api_routes())
    document = get_openapi(
        title="API HTTP do Devaneio",
        version=API_VERSION,
        description=_DESCRIPTION,
        routes=routes,
        tags=[{"name": name, "description": text} for name, text in _TAGS.items()],
    )
    for route in routes:
        for method in route.methods or ():
            _finish(document["paths"][route.path_format][method.lower()], route)
    schemas = document["components"]["schemas"]
    for name in _FASTAPI_ERRORS:
        schemas.pop(name, None)
    document["components"]["securitySchemes"] = {
        "bearer": {
            "type": "http",
            "scheme": "bearer",
            "description": "O token que a mesa devolve ao criar (anfitrião) ou entrar (jogador).",
        }
    }
    return document


def _finish(operation: dict[str, Any], route: GuardedRoute) -> None:
    title, _, notes = (inspect.getdoc(route.endpoint) or "").partition("\n")
    operation["operationId"] = route.name
    operation["summary"] = title.removesuffix(".")
    operation["description"] = " ".join(
        text for text in (" ".join(notes.split()), _ACCESS_NOTES[route.access]) if text
    )
    if route.access in ("bearer", "host"):
        operation["security"] = [{"bearer": []}]
    responses = operation["responses"]
    if 422 not in route.responses:
        responses.pop("422", None)  # o que o FastAPI supõe para rota com parâmetro
    for failure in _common_failures(route):
        response = responses.setdefault(
            str(failure.status), {"description": "", "content": _ERROR_BODY}
        )
        known = response["description"]
        response["description"] = f"{known}; {failure.meaning}" if known else failure.meaning
    success = str(route.status_code or 200)
    responses[success]["description"] = "Criado." if success == "201" else "Sucesso."
    operation["responses"] = dict(sorted(responses.items()))


def _common_failures(route: GuardedRoute) -> list[Failure]:
    """Os erros que a guarda, o corpo e o servidor podem dar a qualquer rota do mesmo tipo."""
    failures = list(_ANY)
    if route.access in ("bearer", "host"):
        failures += _WITH_TOKEN
    if route.body_field is not None:
        failures += _WITH_BODY
    if route.access == "local":
        failures += _LOCAL
    return failures


def render_document() -> str:
    """O documento, pronto para gravar em arquivo."""
    return json.dumps(build_document(), indent=2, ensure_ascii=False) + "\n"


@cache
def document_bytes() -> bytes:
    """O documento em bytes, montado uma vez: as rotas e os modelos não mudam com o servidor de pé."""
    return render_document().encode("utf-8")
