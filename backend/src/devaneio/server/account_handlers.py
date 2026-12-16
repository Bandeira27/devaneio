"""Os handlers das rotas de conta, amigos e convites diretos, e como o pedido prova quem é (cookie de sessão ou token).

É a parte de conta da classe ``Handler`` (``http.py``): ``Handler`` herda deste módulo. O que é comum a todo pedido (ler o
corpo, recusar corpo, o servidor) fica em ``Handler``; aqui só se declara o que se usa dele, para o verificador de tipos.
"""

from __future__ import annotations

import re
from http.server import BaseHTTPRequestHandler
from typing import TYPE_CHECKING, TypeVar

from pydantic import BaseModel

from .account_api import AccountApi
from .accounts import AccountInfo, Authenticated, Started
from .auth import AccountPass, Credential, bearer_token
from .devices import device_label
from .direct_invites import DirectInvites
from .errors import ApiFailure
from .friends import Person
from .library import Library
from .models import (
    AcceptInviteRequest,
    AccountStarted,
    AccountView,
    Done,
    FitRequest,
    FriendRequest,
    FriendsList,
    FriendView,
    InviteRequest,
    LibraryEdit,
    LoginRequest,
    PasswordChange,
    PasswordConfirm,
    RecoverRequest,
    RecoveryCode,
    RenameRequest,
    SaveCharacterRequest,
    SessionView,
    SignupPolicy,
    SignupRequest,
)
from .payload import Payload
from .secure_connection import Connection

if TYPE_CHECKING:
    from .http import ApiServer

M = TypeVar("M", bound=BaseModel)


class AccountHandlers(BaseHTTPRequestHandler):
    """Os handlers de conta; ``Handler`` junta isto ao resto do adaptador."""

    server: ApiServer
    _connection: Connection | None = (
        None  # como a conexão deste pedido deve ser tratada (preguiçoso)
    )
    _set_cookie: str | None = None  # o Set-Cookie da resposta deste pedido, se há

    if TYPE_CHECKING:

        def _read_json(self, model: type[M], *, limit: int = ...) -> M: ...

        def _refuse_body(self) -> None: ...

    def _credential(self) -> Credential | None:
        """Quem pede acesso à mesa: o token de convidado do ``Authorization`` ou, sem ele, a sessão da conta.

        O token vem primeiro. A sessão (cookie) só vale em conexão segura, com a prova de CSRF nos pedidos que mudam
        algo, e renova o cookie quando o servidor regravou ``last_seen_at``.
        """
        # self.headers.get é case-insensitive (email.message.Message), como manda o HTTP.
        token = bearer_token(self.headers.get("Authorization"))
        if token is not None:
            return token
        session = self._cookie_session()
        return None if session is None else AccountPass(session.account_id)

    def _cookie_session(self) -> Authenticated | None:
        api = self.server.account_api
        if api is None:
            return None
        connection = self._connection_info()
        found = api.authenticate(self.command, self.headers, connection)
        if found is None:
            return None
        session, token = found
        if session.renew:
            self._set_cookie = api.start_cookie(token, connection)
        return session

    def _connection_info(self) -> Connection:
        if self._connection is None:
            api = self.server.account_api
            if api is None:
                raise ApiFailure(404, "not_found", f"rota desconhecida: {self.path}")
            self._connection = api.connection(self.client_address[0], self.headers)
        return self._connection

    def _account_entry(self) -> tuple[AccountApi, Connection]:
        """A porta das rotas de conta: 404 sem contas, 403 sem conexão segura ou sem prova de CSRF."""
        api = self.server.account_api
        if api is None:
            raise ApiFailure(404, "not_found", f"rota desconhecida: {self.path}")
        connection = self._connection_info()
        api.guard(self.command, self.headers, connection)
        return api, connection

    def _account_session(self) -> tuple[AccountApi, Connection, Authenticated, str]:
        """Como ``_account_entry`` e exige sessão: ``401`` sem cookie válido."""
        api, connection = self._account_entry()
        found = api.authenticate(self.command, self.headers, connection)
        if found is None:
            raise ApiFailure(401, "unauthorized", "entre na sua conta")
        session, token = found
        if session.renew:
            self._set_cookie = api.start_cookie(token, connection)
        return api, connection, session, token

    def _account_started(
        self, api: AccountApi, connection: Connection, started: Started
    ) -> AccountStarted:
        self._set_cookie = api.start_cookie(started.token, connection)
        return AccountStarted(
            account=_account_view(started.account), recovery_code=started.recovery_code
        )

    def _device(self) -> str:
        return device_label(self.headers.get("User-Agent"))

    # --- rotas de conta ----------------------------------------------------------

    def _signup_policy(self, _match: re.Match[str]) -> tuple[int, Payload]:
        _, connection = self._account_entry()
        self._refuse_body()
        return 200, SignupPolicy(requires_invite=not connection.local)

    def _signup(self, _match: re.Match[str]) -> tuple[int, Payload]:
        api, connection = self._account_entry()
        request = self._read_json(SignupRequest)
        started = api.accounts.signup(
            request.handle,
            request.display_name,
            request.password,
            origin=connection.origin,
            local=connection.local,
            signup_code=request.signup_code,
            label=self._device(),
        )
        return 201, self._account_started(api, connection, started)

    def _login(self, _match: re.Match[str]) -> tuple[int, Payload]:
        api, connection = self._account_entry()
        request = self._read_json(LoginRequest)
        started = api.accounts.login(
            request.handle, request.password, origin=connection.origin, label=self._device()
        )
        return 200, self._account_started(api, connection, started)

    def _recover(self, _match: re.Match[str]) -> tuple[int, Payload]:
        api, connection = self._account_entry()
        request = self._read_json(RecoverRequest)
        started = api.accounts.recover(
            request.handle,
            request.code,
            request.password,
            origin=connection.origin,
            label=self._device(),
        )
        return 200, self._account_started(api, connection, started)

    def _logout(self, _match: re.Match[str]) -> tuple[int, Payload]:
        api, connection = self._account_entry()
        self._refuse_body()
        token = api.token(self.headers)
        if token is not None:
            api.accounts.logout(token)
        self._set_cookie = api.end_cookie(connection)
        return 200, Done()

    def _me(self, _match: re.Match[str]) -> tuple[int, Payload]:
        api, _, session, _ = self._account_session()
        return 200, _account_view(api.accounts.account(session.account_id))

    def _rename_me(self, _match: re.Match[str]) -> tuple[int, Payload]:
        api, _, session, _ = self._account_session()
        request = self._read_json(RenameRequest)
        return 200, _account_view(api.accounts.rename(session.account_id, request.display_name))

    def _my_tables(self, _match: re.Match[str]) -> tuple[int, Payload]:
        _, _, session, _ = self._account_session()
        return 200, self.server.service.my_tables(session.account_id)

    def _friends(self, _match: re.Match[str]) -> tuple[int, Payload]:
        api, _, session, _ = self._account_session()
        return 200, _friends_list(api, session.account_id)

    def _ask_friend(self, _match: re.Match[str]) -> tuple[int, Payload]:
        api, _, session, _ = self._account_session()
        request = self._read_json(FriendRequest)
        api.accounts.friends.ask(session.account_id, request.handle)
        return 200, _friends_list(api, session.account_id)

    def _accept_friend(self, match: re.Match[str]) -> tuple[int, Payload]:
        api, _, session, _ = self._account_session()
        self._refuse_body()
        api.accounts.friends.accept(session.account_id, match.group(1))
        return 200, _friends_list(api, session.account_id)

    def _remove_friend(self, match: re.Match[str]) -> tuple[int, Payload]:
        api, _, session, _ = self._account_session()
        self._refuse_body()
        api.accounts.friends.remove(session.account_id, match.group(1))
        return 200, _friends_list(api, session.account_id)

    def _my_invites(self, _match: re.Match[str]) -> tuple[int, Payload]:
        _, _, session, _ = self._account_session()
        return 200, self._invites().received(session.account_id)

    def _accept_invite(self, match: re.Match[str]) -> tuple[int, Payload]:
        _, _, session, _ = self._account_session()
        request = self._read_json(AcceptInviteRequest)
        return 200, self._invites().accept(session.account_id, match.group(1), request.name)

    def _decline_invite(self, match: re.Match[str]) -> tuple[int, Payload]:
        _, _, session, _ = self._account_session()
        self._refuse_body()
        self._invites().decline(session.account_id, match.group(1))
        return 200, Done()

    def _table_invites(self, match: re.Match[str]) -> tuple[int, Payload]:
        return 200, self._invites().pending(match.group(1), self._host_credential())

    def _invite_friend(self, match: re.Match[str]) -> tuple[int, Payload]:
        request = self._read_json(InviteRequest)
        invites = self._invites()
        invites.invite(match.group(1), self._host_credential(), request.account_id)
        return 201, invites.pending(match.group(1), self._host_credential())

    def _cancel_invite(self, match: re.Match[str]) -> tuple[int, Payload]:
        self._refuse_body()
        invites = self._invites()
        invites.cancel(match.group(1), self._host_credential(), match.group(2))
        return 200, invites.pending(match.group(1), self._host_credential())

    def _my_characters(self, _match: re.Match[str]) -> tuple[int, Payload]:
        _, _, session, _ = self._account_session()
        return 200, self._library().of(session.account_id)

    def _save_character(self, _match: re.Match[str]) -> tuple[int, Payload]:
        _, _, session, _ = self._account_session()
        request = self._read_json(SaveCharacterRequest)
        saved = self._library().save(session.account_id, request.table_id, request.character_id)
        return 201, saved

    def _edit_character(self, match: re.Match[str]) -> tuple[int, Payload]:
        _, _, session, _ = self._account_session()
        request = self._read_json(LibraryEdit)
        return 200, self._library().edit(session.account_id, match.group(1), request)

    def _delete_character(self, match: re.Match[str]) -> tuple[int, Payload]:
        _, _, session, _ = self._account_session()
        self._refuse_body()
        self._library().delete(session.account_id, match.group(1))
        return 200, Done()

    def _fit_character(self, match: re.Match[str]) -> tuple[int, Payload]:
        _, _, session, _ = self._account_session()
        request = self._read_json(FitRequest)
        return 200, self._library().fit(session.account_id, match.group(1), request.table_id)

    def _library(self) -> Library:
        library = self.server.library
        if library is None:
            raise ApiFailure(404, "not_found", f"rota desconhecida: {self.path}")
        return library

    def _invites(self) -> DirectInvites:
        invites = self.server.direct_invites
        if invites is None:
            raise ApiFailure(404, "not_found", f"rota desconhecida: {self.path}")
        return invites

    def _host_credential(self) -> Credential:
        credential = self._credential()
        if credential is None:
            raise ApiFailure(401, "unauthorized", "token ausente")
        return credential

    def _my_sessions(self, _match: re.Match[str]) -> tuple[int, Payload]:
        api, _, session, _ = self._account_session()
        return 200, [
            SessionView(
                id=s.id,
                label=s.label,
                created_at=s.created_at,
                last_seen_at=s.last_seen_at,
                current=s.current,
            )
            for s in api.accounts.sessions(session.account_id, session.session_id)
        ]

    def _revoke_session(self, match: re.Match[str]) -> tuple[int, Payload]:
        api, connection, session, _ = self._account_session()
        self._refuse_body()
        api.accounts.revoke(session.account_id, match.group(1))
        if match.group(1) == session.session_id:
            self._set_cookie = api.end_cookie(connection)
        return 200, Done()

    def _logout_others(self, _match: re.Match[str]) -> tuple[int, Payload]:
        api, _, session, _ = self._account_session()
        request = self._read_json(PasswordConfirm)
        api.accounts.revoke_all(session.account_id, request.password, keep=session.session_id)
        return 200, Done()

    def _change_password(self, _match: re.Match[str]) -> tuple[int, Payload]:
        api, _, session, _ = self._account_session()
        request = self._read_json(PasswordChange)
        api.accounts.change_password(
            session.account_id, request.current, request.new, keep=session.session_id
        )
        return 200, Done()

    def _new_recovery_code(self, _match: re.Match[str]) -> tuple[int, Payload]:
        api, _, session, _ = self._account_session()
        request = self._read_json(PasswordConfirm)
        return 200, RecoveryCode(
            recovery_code=api.accounts.renew_recovery_code(session.account_id, request.password)
        )

    def _claim_seat(self, match: re.Match[str]) -> tuple[int, Payload]:
        _, _, session, _ = self._account_session()
        self._refuse_body()
        guest = bearer_token(self.headers.get("Authorization"))
        if guest is None:
            raise ApiFailure(401, "unauthorized", "token ausente")
        return 200, self.server.service.claim_seat(match.group(1), guest, session.account_id)


def _friends_list(api: AccountApi, account_id: str) -> FriendsList:
    view = api.accounts.friends.of(account_id)

    def shown(people: list[Person]) -> list[FriendView]:
        return [FriendView(id=p.id, handle=p.handle, display_name=p.display_name) for p in people]

    return FriendsList(
        friends=shown(view.friends), incoming=shown(view.incoming), outgoing=shown(view.outgoing)
    )


def _account_view(info: AccountInfo) -> AccountView:
    return AccountView(id=info.id, handle=info.handle, display_name=info.display_name)
