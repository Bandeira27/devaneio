"""A fronteira HTTP das contas: conexão segura, CSRF e o cookie da sessão (rule 05, item 26).

As rotas perguntam aqui, por ``http/door.py``. Toda rota de conta exige conexão segura (``secure_connection``) e, se muda algo, a
prova de CSRF. A credencial de quem usa a sessão é o cookie, lido só em conexão segura e só depois de a sessão valer.
"""

from __future__ import annotations

from email.message import Message

from .accounts import IDLE_SESSION, AccountService, Authenticated
from .cookies import clear_cookie, cookie_name, read_cookie, session_cookie
from .editor import host_allowed
from .errors import ApiFailure
from .secure_connection import Connection, check_csrf, describe


class AccountApi:
    """As regras HTTP das contas, sem tocar no socket: recebe cabeçalhos e devolve decisões."""

    def __init__(self, accounts: AccountService, *, port: int, trust_proxy: bool) -> None:
        self.accounts = accounts
        self._port = port
        self._name = cookie_name(port)
        self._trust_proxy = trust_proxy

    def connection(self, peer: str, headers: Message) -> Connection:
        """Como a conexão deste pedido deve ser tratada."""
        return describe(peer, headers, trust_proxy=self._trust_proxy)

    def guard(self, method: str, headers: Message, connection: Connection) -> None:
        """Recusa (``403``) o que não veio de conexão segura e, se muda algo, o que falha a prova de CSRF."""
        if not connection.secure:
            raise ApiFailure(
                403,
                "https_required",
                "contas só funcionam em conexão segura (HTTPS ou o próprio localhost)",
            )
        if connection.local and not host_allowed(headers.get("Host"), self._port):
            # "local" vale o cadastro sem convite: um nome de fora apontado para o loopback (DNS rebinding) não o ganha.
            raise ApiFailure(403, "origin_not_allowed", "origem não permitida")
        check_csrf(method, headers, connection, trust_proxy=self._trust_proxy)

    def token(self, headers: Message) -> str | None:
        """O token do cookie de sessão, se o pedido traz um com forma válida."""
        return read_cookie(headers.get("Cookie"), self._name)

    def authenticate(
        self, method: str, headers: Message, connection: Connection
    ) -> tuple[Authenticated, str] | None:
        """A sessão do cookie, ou ``None`` se não há cookie, a conexão é insegura ou a sessão não vale.

        Sessão válida num pedido que muda algo passa pela prova de CSRF (``403`` se falha): só o que usa o cookie
        precisa dela, então o convidado, que manda o token no ``Authorization``, não é afetado.
        """
        token = self.token(headers)
        if token is None or not connection.secure:
            return None
        found = self.accounts.authenticate(token)
        if found is None:
            return None
        check_csrf(method, headers, connection, trust_proxy=self._trust_proxy)
        return found, token

    def start_cookie(self, token: str, connection: Connection) -> str:
        """O ``Set-Cookie`` que entrega (ou renova) a sessão: dura o tempo de ociosidade, que cada uso estende."""
        return session_cookie(self._name, token, max_age=int(IDLE_SESSION), secure=connection.https)

    def end_cookie(self, connection: Connection) -> str:
        """O ``Set-Cookie`` que apaga a sessão no navegador."""
        return clear_cookie(self._name, secure=connection.https)
