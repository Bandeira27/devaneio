"""O que as rotas pedem: os serviços, quem está chamando e os parâmetros que se repetem."""

from __future__ import annotations

from collections.abc import Callable
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Path, Query, Request
from pydantic import BeforeValidator

from ...accounts import Authenticated
from ...app import TableService
from ...auth import Credential
from ...direct_invites import DirectInvites
from ...editor import EditorService
from ...errors import ApiFailure
from ...library import Library
from ...models import ErrorResponse
from ...settings_store import SettingsStore
from ..body import MAX_BODY, Access, guarded_route
from ..door import AccountDoor
from ..exchange import Exchange, exchange_of
from ..services import Services
from ..waits import Waits
from .failures import Failure

MAX_WAIT = 30  # segundos de long-poll


def router(
    access: Access, *, before: Callable[[Exchange], None] | None = None, limit: int = MAX_BODY
) -> APIRouter:
    """Um grupo de rotas com o mesmo acesso.

    ``access`` só documenta; quem barra é ``before`` (roda antes de ler o corpo), o serviço ou, em ``/editor/*``, o
    perímetro. ``limit`` é o maior corpo aceito, em bytes.
    """
    return APIRouter(route_class=guarded_route(access=access, before=before, limit=limit))


def fails(*failures: Failure) -> dict[int | str, dict[str, Any]]:
    """Os erros de uma rota para a referência: um item por status, com os motivos juntos."""
    reasons: dict[int | str, list[str]] = {}
    for failure in failures:
        reasons.setdefault(failure.status, []).append(failure.meaning)
    return {
        status: {"model": ErrorResponse, "description": "; ".join(meanings)}
        for status, meanings in reasons.items()
    }


# --- quem pode chamar, antes de ler o corpo ----------------------------------------


def may_create_table(exchange: Exchange) -> None:
    """Fora desta máquina, só quem entrou numa conta cria mesa: ``401``."""
    if exchange.session is None and not (exchange.from_this_machine and exchange.local_host):
        raise ApiFailure(
            401, "sign_in_required", "criar uma mesa fora desta máquina exige entrar numa conta"
        )


def open_door(exchange: Exchange) -> None:
    """As rotas de conta só atendem conexão segura, com prova de CSRF no que muda algo: ``403``."""
    AccountDoor(exchange).guard()


def signed_in(exchange: Exchange) -> None:
    """Como ``open_door`` e exige sessão: ``401`` sem cookie válido."""
    open_door(exchange)
    _member(exchange)


# --- dependências ------------------------------------------------------------------


def _services(request: Request) -> Services:
    services = request.app.state.services
    assert isinstance(services, Services)  # noqa: S101 — posto por ``create_app``
    return services


def _found[T](part: T | None, exchange: Exchange) -> T:
    """A parte do servidor que a rota usa; desligada, a rota não existe (``404``)."""
    if part is None:
        raise ApiFailure(404, "not_found", f"rota desconhecida: {exchange.path}")
    return part


type _All = Annotated[Services, Depends(_services)]
type Asked = Annotated[Exchange, Depends(exchange_of)]


def _service(services: _All) -> TableService:
    return services.tables


def _editor(services: _All, asked: Asked) -> EditorService:
    return _found(services.editor, asked)


def _settings(services: _All, asked: Asked) -> SettingsStore:
    return _found(_editor(services, asked).settings, asked)


def _invites(services: _All, asked: Asked) -> DirectInvites:
    return _found(services.invites, asked)


def _library(services: _All, asked: Asked) -> Library:
    return _found(services.library, asked)


def _waits(services: _All) -> Waits:
    return services.waits


def _member(asked: Asked) -> Authenticated:
    if asked.session is None:
        raise ApiFailure(401, "unauthorized", "entre na sua conta")
    return asked.session


def _credential(asked: Asked) -> Credential:
    if asked.credential is None:
        raise ApiFailure(401, "unauthorized", "token ausente")
    return asked.credential


type Service = Annotated[TableService, Depends(_service)]
type Editor = Annotated[EditorService, Depends(_editor)]
type Settings = Annotated[SettingsStore, Depends(_settings)]
type Invites = Annotated[DirectInvites, Depends(_invites)]
type OwnLibrary = Annotated[Library, Depends(_library)]
type CurrentWaits = Annotated[Waits, Depends(_waits)]
type Door = Annotated[AccountDoor, Depends(AccountDoor.of)]
type Member = Annotated[Authenticated, Depends(_member)]
type HostCredential = Annotated[Credential, Depends(_credential)]


# --- parâmetros --------------------------------------------------------------------


def _digits(raw: object) -> object:
    """Só algarismos ASCII: o Pydantic sozinho também leria ``+5``, ``1_0`` e ``1.0``."""
    if isinstance(raw, str) and not (raw.isascii() and raw.isdigit()):
        raise ValueError("precisa ser um inteiro não negativo")
    return raw


# Sem ``type``: um apelido nomeado viraria um esquema à parte na referência.
Index = Annotated[int, Query(ge=0, lt=10**9), BeforeValidator(_digits)]
Sequence = Annotated[int, Query(ge=0, lt=10**16), BeforeValidator(_digits)]
Wait = Annotated[int, Query(ge=0, le=MAX_WAIT), BeforeValidator(_digits)]

TableId = Annotated[str, Path(description="Id da mesa.")]
CharacterId = Annotated[str, Path(description="Id do personagem.")]
LibraryId = Annotated[str, Path(description="Id do personagem na biblioteca da conta.")]
NpcId = Annotated[str, Path(description="Id do NPC.")]
CampaignId = Annotated[str, Path(description="Id da campanha.")]
DraftId = Annotated[str, Path(description="Id do rascunho.")]
SystemId = Annotated[str, Path(description="Id do sistema de regras.")]
SessionId = Annotated[str, Path(description="Id da sessão (um aparelho conectado).")]
AccountId = Annotated[
    str, Path(description="Id da conta da outra pessoa (como a lista de amigos o devolve).")
]


def refuse_repeated_query(request: Request) -> None:
    """Parâmetro repetido é ``400``: sem isto o FastAPI ficaria com o último, calado."""
    names = [name for name, _ in request.query_params.multi_items()]
    if len(names) != len(set(names)):
        raise ApiFailure(400, "bad_request", "parâmetro repetido na URL")
