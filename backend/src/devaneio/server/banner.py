"""Quadro de abertura do servidor: o que subiu, onde e com o quê, em colunas.

Cor só quando a saída é um terminal (mesma regra do registro de acessos).
"""

from __future__ import annotations

from pathlib import Path

from .accesslog import BOLD, DIM, RESET, YELLOW


def banner(
    *,
    address: str,
    campaigns: int,
    campaigns_dir: Path,
    data_dir: Path,
    editor_url: str | None,
    llm: str | None,
    color: bool,
) -> str:
    """Monta o quadro de abertura; ``editor_url`` e ``llm`` ausentes viram linhas sem destaque."""

    def paint(text: str, *codes: str) -> str:
        return f"{''.join(codes)}{text}{RESET}" if color else text

    rows = [
        ("Endereço", paint(address, BOLD)),
        ("Campanhas", f"{campaigns} em {campaigns_dir.resolve()}"),
        ("Mesas", f"gravadas em {data_dir.resolve()}"),
        ("Editor", f"{editor_url} (só neste computador)" if editor_url else "desligado"),
    ]
    if llm is None:
        rows.append(("LLM", "desligado"))
    else:
        rows.append(
            ("LLM", f"{llm}\n{' ' * 13}{paint('o contexto das mesas vai a esse servidor', YELLOW)}")
        )
    lines = ["", paint("Devaneio · mesa em grupo", BOLD)]
    lines += [f"  {paint(f'{name:<10}', DIM)} {value}" for name, value in rows]
    lines.append("")
    return "\n".join(lines)
