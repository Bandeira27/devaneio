"""Senhas das contas: scrypt da biblioteca padrão, com os parâmetros dentro do próprio hash.

O formato é ``scrypt$N$r$p$sal$hash`` (sal e hash em base64). Quem verifica lê os parâmetros do texto guardado,
então endurecer o custo depois não quebra as contas que já existem. O scrypt gasta memória (cerca de 32 MiB por
cálculo no custo de jogo) e o servidor atende cada pedido numa thread, sem limite: por isso o cálculo só roda dentro
de um semáforo, e quem chega com ele cheio recebe ``429`` em vez de esperar.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import secrets
import threading
import unicodedata
from collections.abc import Callable, Iterator
from contextlib import contextmanager

from .errors import ApiFailure

SCHEME = "scrypt"
LOCKED = "!"  # hash que nunca confere: a conta fica sem senha até alguém definir outra
MIN_PASSWORD = 8
MAX_PASSWORD = 128
DEFAULT_N = 2**15  # 32 MiB com r=8
DEFAULT_R = 8
DEFAULT_P = 1
SALT_BYTES = 16
KEY_BYTES = 32
MAX_N = 2**17  # um hash pedindo mais que isso não é calculado
MAX_R = 16
MAX_P = 4
_FORBIDDEN = {"Cc", "Cf", "Cs", "Co", "Cn", "Zl", "Zp"}


def normalize(password: str) -> str:
    """A senha como será usada (NFKC), ou ``422 bad_password`` se não presta.

    Recusa tamanho fora de 8 a 128 caracteres e caractere de controle ou invisível, que a pessoa não veria ao digitar.
    """
    text = unicodedata.normalize("NFKC", password)
    if not MIN_PASSWORD <= len(text) <= MAX_PASSWORD:
        raise ApiFailure(
            422,
            "bad_password",
            f"a senha precisa ter de {MIN_PASSWORD} a {MAX_PASSWORD} caracteres",
        )
    if any(unicodedata.category(ch) in _FORBIDDEN for ch in text):
        raise ApiFailure(
            422, "bad_password", "a senha não pode ter caracteres de controle ou invisíveis"
        )
    return text


class Passwords:
    """Faz e confere hashes de senha, com no máximo ``concurrency`` cálculos ao mesmo tempo."""

    def __init__(
        self,
        *,
        n: int = DEFAULT_N,
        r: int = DEFAULT_R,
        p: int = DEFAULT_P,
        concurrency: int = 2,
        scrypt: Callable[..., bytes] = hashlib.scrypt,
    ) -> None:
        self._n, self._r, self._p = n, r, p
        self._slots = threading.BoundedSemaphore(concurrency)
        self._scrypt = scrypt

    def hash(self, password: str) -> str:
        """O hash de uma senha nova (sal aleatório). ``422`` se a senha não presta, ``429`` se o servidor está ocupado."""
        text = normalize(password)
        salt = secrets.token_bytes(SALT_BYTES)
        with self._slot():
            key = self._derive(text, salt, self._n, self._r, self._p)
        return _format(self._n, self._r, self._p, salt, key)

    def verify(self, password: str, stored: str) -> bool:
        """A senha confere com o hash guardado? Hash trancado ou malformado nunca confere.

        Mesmo assim gasta o cálculo de um hash comum, para o tempo não dizer se a conta tinha senha. ``429`` se ocupado.
        """
        parsed = _parse(stored)
        if parsed is None:
            self.burn(password)
            return False
        n, r, p, salt, expected = parsed
        text = unicodedata.normalize("NFKC", password)[: MAX_PASSWORD * 2]
        with self._slot():
            key = self._derive(text, salt, n, r, p)
        return hmac.compare_digest(key, expected)

    def burn(self, password: str) -> None:
        """Gasta o mesmo cálculo de uma conferência, sem resultado: para o tempo de um usuário inexistente."""
        text = unicodedata.normalize("NFKC", password)[: MAX_PASSWORD * 2]
        with self._slot():
            self._derive(text, b"\0" * SALT_BYTES, self._n, self._r, self._p)

    def _derive(self, text: str, salt: bytes, n: int, r: int, p: int) -> bytes:
        return self._scrypt(
            text.encode("utf-8"),
            salt=salt,
            n=n,
            r=r,
            p=p,
            maxmem=2 * 128 * n * r + 1024 * 1024,
            dklen=KEY_BYTES,
        )

    @contextmanager
    def _slot(self) -> Iterator[None]:
        if not self._slots.acquire(blocking=False):
            raise ApiFailure(
                429,
                "busy",
                "o servidor está conferindo outras senhas; tente de novo",
                retry_after=2,
            )
        try:
            yield
        finally:
            self._slots.release()


def _format(n: int, r: int, p: int, salt: bytes, key: bytes) -> str:
    def encode(raw: bytes) -> str:
        return base64.b64encode(raw).decode("ascii")

    return f"{SCHEME}${n}${r}${p}${encode(salt)}${encode(key)}"


def _parse(stored: str) -> tuple[int, int, int, bytes, bytes] | None:
    parts = stored.split("$")
    if len(parts) != 6 or parts[0] != SCHEME:
        return None
    try:
        n, r, p = int(parts[1]), int(parts[2]), int(parts[3])
        salt = base64.b64decode(parts[4], validate=True)
        key = base64.b64decode(parts[5], validate=True)
    except (ValueError, binascii.Error):
        return None
    if not (2 <= n <= MAX_N and n & (n - 1) == 0 and 1 <= r <= MAX_R and 1 <= p <= MAX_P):
        return None
    if not salt or not key:
        return None
    return n, r, p, salt, key
