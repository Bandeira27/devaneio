"""Recarga automática do servidor para quem desenvolve (``devaneio --recarregar``).

Um vigia sobe o servidor de verdade como processo filho e o reinicia quando um ``.py`` do pacote
muda. A biblioteca ``watchfiles`` é só de desenvolvimento: quem apenas joga não precisa dela.
"""

from __future__ import annotations

import importlib
import shlex
import sys
from pathlib import Path

RELOAD_FLAG = "--recarregar"


def source_dir() -> Path:
    """A pasta do pacote ``devaneio``: o que o vigia observa."""
    return Path(__file__).resolve().parent.parent


def child_command(arguments: list[str]) -> list[str]:
    """O comando do servidor filho: os mesmos argumentos, sem a recarga e sem reabrir o navegador."""
    kept = [argument for argument in arguments if argument != RELOAD_FLAG]
    return [sys.executable, "-m", "devaneio.server", *kept, "--sem-navegador"]


def watch_and_restart(arguments: list[str]) -> int:
    """Vigia o código e reinicia o servidor a cada mudança, até Ctrl+C; devolve o código de saída."""
    try:
        watchfiles = importlib.import_module("watchfiles")
    except ImportError:
        print(
            "erro: --recarregar precisa da biblioteca watchfiles "
            "(cd backend && uv pip install -e '.[dev]').",
            file=sys.stderr,
        )
        return 1
    print("Recarga automática ligada: o servidor reinicia quando o código Python muda.")
    watchfiles.run_process(
        source_dir(),
        target=shlex.join(child_command(arguments)),
        target_type="command",
    )
    return 0
