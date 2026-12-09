"""O cookie da sessão de conta: formato de ``Set-Cookie`` e leitura do ``Cookie``, sem biblioteca de terceiros.

O nome inclui a porta (``dv_session_8765``): cookies não isolam porta, e dois servidores no mesmo host compartilhariam
o cookie sem isso. O valor é o token da sessão (``token_urlsafe``), então só caracteres de URL segura são aceitos.
"""

from __future__ import annotations

import re

_TOKEN = re.compile(r"[A-Za-z0-9_-]{1,256}\Z")


def cookie_name(port: int) -> str:
    """O nome do cookie de sessão deste servidor."""
    return f"dv_session_{port}"


def session_cookie(name: str, token: str, *, max_age: int, secure: bool) -> str:
    """O ``Set-Cookie`` que entrega a sessão: ``HttpOnly``, ``SameSite=Strict`` e, atrás de HTTPS, ``Secure``."""
    return _format(name, token, max_age, secure)


def clear_cookie(name: str, *, secure: bool) -> str:
    """O ``Set-Cookie`` que apaga a sessão no navegador."""
    return _format(name, "", 0, secure)


def read_cookie(header: str | None, name: str) -> str | None:
    """O valor do cookie ``name`` no cabeçalho ``Cookie``, ou ``None`` se falta ou não tem a forma de um token."""
    if not header:
        return None
    for part in header.split(";"):
        key, sep, value = part.strip().partition("=")
        if sep and key == name:
            return value if _TOKEN.match(value) else None
    return None


def _format(name: str, value: str, max_age: int, secure: bool) -> str:
    text = f"{name}={value}; Max-Age={max_age}; Path=/; HttpOnly; SameSite=Strict"
    return f"{text}; Secure" if secure else text
