"""De onde veio o pedido e se a conexão até o servidor foi segura, para as rotas de conta (rule 05, item 26).

O servidor fala HTTP puro; HTTPS só existe se um proxy ou túnel ficar na frente dele. Então ``X-Forwarded-Proto`` só é
levado em conta quando o anfitrião declarou o proxy (``trust_proxy``) **e** o endereço TCP de quem se conectou é de
loopback: o endereço TCP o cliente não forja, o cabeçalho ele forja. Sem a declaração, ou com o par fora do loopback,
qualquer cabeçalho de encaminhamento é ignorado e a conexão vale como insegura.

| par TCP        | proxy declarado | cabeçalhos de encaminhamento | resultado                          |
| -------------- | --------------- | ---------------------------- | ---------------------------------- |
| loopback       | tanto faz       | nenhum                       | segura e local (o navegador é daqui) |
| loopback       | sim             | ``X-Forwarded-Proto: https`` | segura (HTTPS), não local          |
| loopback       | sim             | outros ou proto diferente    | insegura                           |
| loopback       | não             | algum                        | insegura                           |
| fora do loopback | tanto faz     | tanto faz                    | insegura                           |
"""

from __future__ import annotations

import ipaddress
from collections.abc import Mapping
from dataclasses import dataclass
from email.message import Message

from .editor import FORWARDING_HEADERS, peer_is_local
from .errors import ApiFailure

CSRF_HEADER = "X-Devaneio"
CSRF_VALUE = "1"
_SAFE_METHODS = ("GET", "HEAD")


@dataclass(frozen=True)
class Connection:
    """O que se sabe da conexão de um pedido."""

    secure: bool  # as rotas de conta só atendem conexão segura
    local: bool  # o navegador está na máquina do servidor, sem proxy no meio
    https: bool  # o navegador falou HTTPS com o proxy (o cookie leva ``Secure``)
    origin: str  # o endereço de quem chamou: a chave dos limites de tentativa


def describe(peer: str, headers: Message | Mapping[str, str], *, trust_proxy: bool) -> Connection:
    """Classifica a conexão de um pedido pela tabela do módulo."""
    forwarded = any(headers.get(name) is not None for name in FORWARDING_HEADERS)
    if peer_is_local(peer) and not forwarded:
        return Connection(secure=True, local=True, https=False, origin=peer)
    if peer_is_local(peer) and trust_proxy:
        https = _proto_is_https(headers)
        return Connection(
            secure=https, local=False, https=https, origin=_forwarded_origin(headers, peer)
        )
    return Connection(secure=False, local=False, https=False, origin=peer)


def check_csrf(
    method: str, headers: Message | Mapping[str, str], connection: Connection, *, trust_proxy: bool
) -> None:
    """Recusa (``403``) pedido que muda algo sem o cabeçalho próprio ou vindo de outra origem.

    O cabeçalho ``X-Devaneio`` força o navegador de outro site a um preflight, e o servidor não responde a ``OPTIONS``
    (não há CORS). ``Origin``, se vier, precisa ser o do próprio servidor: o esquema é o da conexão e o ``Host`` é o
    pedido ou, atrás de proxy declarado em HTTPS, o ``X-Forwarded-Host``.
    """
    if method in _SAFE_METHODS:
        return
    if headers.get(CSRF_HEADER) != CSRF_VALUE:
        raise ApiFailure(403, "csrf", f"o pedido precisa do cabeçalho {CSRF_HEADER}: {CSRF_VALUE}")
    origin = headers.get("Origin")
    if origin is None:
        return
    scheme = "https" if connection.https else "http"
    hosts = [headers.get("Host")]
    if trust_proxy and connection.https:
        forwarded = headers.get("X-Forwarded-Host")
        hosts.append(None if forwarded is None or "," in forwarded else forwarded)
    allowed = {f"{scheme}://{h.strip().lower()}" for h in hosts if h}
    if origin.strip().lower() not in allowed:
        raise ApiFailure(403, "origin_not_allowed", "origem não permitida")


def _proto_is_https(headers: Message | Mapping[str, str]) -> bool:
    values = headers.get_all("X-Forwarded-Proto") if isinstance(headers, Message) else None
    if values is None:
        single = headers.get("X-Forwarded-Proto")
        values = [] if single is None else [single]
    return len(values) == 1 and values[0].strip().lower() == "https"


def _forwarded_origin(headers: Message | Mapping[str, str], peer: str) -> str:
    """O último endereço de ``X-Forwarded-For``: o que o proxy viu; os anteriores quem chamou pode ter escrito."""
    # Proxy que acrescenta uma linha nova (em vez de unir por vírgula) deixa a do cliente primeiro: vale a última linha.
    lines = headers.get_all("X-Forwarded-For") if isinstance(headers, Message) else None
    if lines is None:
        single = headers.get("X-Forwarded-For")
        lines = [] if single is None else [single]
    if not lines:
        return peer
    last = lines[-1].split(",")[-1].strip()
    try:
        return str(ipaddress.ip_address(last))
    except ValueError:
        return peer
