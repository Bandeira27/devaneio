"""Os tipos da tabela de rotas e os erros e rótulos que as rotas repetem.

``Endpoint`` descreve uma rota para o roteador (``http.py``) e para o documento OpenAPI (``openapi.py``). Só dados:
nada aqui importa o servidor HTTP. As rotas em si ficam em ``routes.py`` (mesa, jogo, catálogo, editor) e em
``account_routes.py`` (conta, amigos e convites diretos).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel

type Access = Literal["public", "bearer", "host", "local", "account"]
"""Quem chama: ``public`` sem token; ``bearer`` jogador ou anfitrião; ``host`` só o anfitrião; ``local`` só a própria máquina; ``account`` quem tem sessão de conta (cookie)."""


@dataclass(frozen=True)
class ListOf:
    """A resposta é uma lista de ``item``."""

    item: type[BaseModel]


@dataclass(frozen=True)
class OneOf:
    """A resposta é um dos ``options``, conforme quem pergunta."""

    options: tuple[type[BaseModel], ...]


type Body = type[BaseModel] | ListOf | OneOf


@dataclass(frozen=True)
class Query:
    """Um parâmetro de query inteiro."""

    name: str
    description: str
    minimum: int = 0
    maximum: int | None = None


@dataclass(frozen=True)
class Failure:
    """Um erro que a rota pode devolver, com o código estável e o motivo."""

    status: int
    meaning: str


@dataclass(frozen=True)
class Endpoint:
    """Uma rota: o que o roteador atende e o que a documentação conta dela."""

    method: str
    path: str  # com parâmetros entre chaves: /tables/{table_id}
    handler: str  # nome do método de Handler que atende a rota
    tag: str
    summary: str
    access: Access
    response: Body
    status: int = 200
    request: type[BaseModel] | None = None
    query: tuple[Query, ...] = ()
    failures: tuple[Failure, ...] = ()
    notes: str = ""

    @property
    def pattern(self) -> re.Pattern[str]:
        """A expressão que reconhece o caminho: cada ``{nome}`` casa um segmento inteiro."""
        return re.compile("^" + re.sub(r"\{\w+\}", "([^/]+)", self.path) + "$")


BAD_BODY = Failure(400, "`bad_request`: corpo inválido")
NO_TABLE = Failure(404, "`table_not_found`: mesa inexistente")
STALE = Failure(409, "`stale_revision`: a revisão do cliente ficou velha, leia de novo")
NO_ACTION = Failure(409, "`paused`, `ended` ou `not_started`: a fase da mesa não permite")
UNREADABLE = Failure(409, "`table_unreadable`: a mesa não pôde ser lida")
NOT_LOCAL = Failure(404, "`not_found`: fora da própria máquina, ou servidor sem editor")
NO_CAMPAIGN = Failure(404, "`not_found`: campanha desconhecida")
NO_CAMPAIGN_TABLES = Failure(404, "`campaign_not_found`: campanha inexistente")
INVALID = Failure(422, "`campaign_invalid`: a campanha tem erros; corrija antes de salvar")
NO_ARCHIVED = Failure(404, "`table_not_found`: mesa arquivada inexistente")
SECURE = Failure(
    403,
    "`https_required`: conta só em conexão segura (HTTPS por proxy declarado, ou o próprio localhost); "
    "`csrf`: falta o cabeçalho `X-Devaneio: 1` num pedido que muda algo; "
    "`origin_not_allowed`: o `Origin` não é o do próprio servidor",
)
NO_SESSION = Failure(401, "`unauthorized`: sem sessão (cookie ausente, vencido ou revogado)")
BAD_CREDENTIALS = Failure(
    401, "`invalid_credentials`: usuário ou senha incorretos (a mesma resposta para os dois)"
)
RATE = Failure(
    429,
    "`rate_limited`: tentativas demais, espere o `Retry-After`; `busy`: o servidor está conferindo outras senhas",
)
BAD_PASSWORD = Failure(
    422, "`bad_password`: a senha precisa ter de 8 a 128 caracteres, sem controle nem invisíveis"
)

ACCOUNT = "Conta"
CATALOG = "Catálogo"
TABLE = "Mesa"
PLAY = "Jogo"
HOST = "Anfitrião"
INVITE_HOST_FAILURES = (
    NO_TABLE,
    Failure(401, "`unauthorized`: sem credencial de jogador da mesa"),
    Failure(
        403,
        "`forbidden` (não é o anfitrião) ou `account_required` (o anfitrião não está com a conta)",
    ),
)
EDITOR_CAMPAIGNS = "Editor: campanhas"
EDITOR_TABLES = "Editor: mesas"
EDITOR_SYSTEMS = "Editor: sistemas de regras"
EDITOR_LLM = "Editor: mestre de IA"
EDITOR_ACCOUNTS = "Editor: contas"
