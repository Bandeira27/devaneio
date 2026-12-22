"""Linha legível do registro de acessos do servidor.

Uma linha por pedido, em colunas: hora, método, rota, status e duração. Cor só quando a saída é um
terminal (e ``NO_COLOR`` não está definido). Nunca recebe cabeçalho, corpo nem query string.
"""

from __future__ import annotations

import os
from datetime import datetime
from typing import TextIO

RESET = "\033[0m"
DIM = "\033[2m"
BOLD = "\033[1m"
GREEN = "\033[32m"
CYAN = "\033[36m"
YELLOW = "\033[33m"
RED = "\033[31m"

PATH_WIDTH = 46  # rotas maiores que isto são cortadas no meio, para a coluna do status não andar
LOOPBACK = ("127.0.0.1", "::1", "localhost")


def use_color(stream: TextIO) -> bool:
    """Diz se ``stream`` aceita cores: um terminal, sem ``NO_COLOR`` e sem ``TERM=dumb``."""
    if os.environ.get("NO_COLOR") or os.environ.get("TERM") == "dumb":
        return False
    return stream.isatty()


def status_color(status: int) -> str:
    """A cor do status: verde 2xx, ciano 3xx, amarelo 4xx e vermelho de 5xx em diante."""
    if status < 300:
        return GREEN
    if status < 400:
        return CYAN
    return YELLOW if status < 500 else RED


def shorten(path: str, width: int = PATH_WIDTH) -> str:
    """Corta a rota no meio com reticências quando passa de ``width`` caracteres."""
    if len(path) <= width:
        return path
    head = (width - 1) // 2
    return f"{path[:head]}…{path[-(width - 1 - head) :]}"


def duration_text(seconds: float) -> str:
    """Duração curta: ``850 µs``, ``12 ms`` ou ``1.4 s``."""
    if seconds < 0.001:
        return f"{seconds * 1_000_000:.0f} µs"
    if seconds < 1:
        return f"{seconds * 1000:.0f} ms"
    return f"{seconds:.1f} s"


def printable(text: str) -> str:
    r"""Texto que veio da rede, pronto para o terminal: o que não é imprimível vira ``\x1b``, ``\x9b``..."""
    return "".join(ch if ch.isprintable() else f"\\x{ord(ch):02x}" for ch in text)


def access_line(
    *,
    when: datetime,
    client: str,
    method: str,
    path: str,
    status: int | str,
    seconds: float | None,
    color: bool,
) -> str:
    """Monta a linha de um pedido; o cliente só aparece quando não é esta máquina."""

    def paint(text: str, *codes: str) -> str:
        return f"{''.join(codes)}{text}{RESET}" if color else text

    code = int(status) if str(status).isdigit() else 0
    parts = [
        paint(when.strftime("%H:%M:%S"), DIM),
        paint(f"{printable(method):<7}", BOLD),
        f"{shorten(printable(path)):<{PATH_WIDTH}}",
        paint(f"{status!s:>3}", status_color(code) if code else DIM),
        paint(f"{duration_text(seconds):>7}" if seconds is not None else "", DIM),
    ]
    if client not in LOOPBACK:
        parts.append(paint(printable(client), DIM))
    return " ".join(parts).rstrip()
