"""Gera as duas folhas do d6 (public/sprites/), no mesmo renderizador do d20, da mão e da chave.

Um teste de 2d6 mostra dois cubos; a cena usa estas folhas uma vez para cada dado.

- `d6.png`: 6 quadros do cubo pousado, um por face; os pontos vêm em pixel, na cor do contorno, sobre a face da frente.
  A câmera vê o cubo um pouco de cima e de lado (a frente, o topo e a lateral direita), como o d20.
- `d6p.png`: 16 quadros do cubo em voo, girando e crescendo até a pose do cubo pousado (sem pontos: a face só se
  revela quando ele pousa).

48 x 48 por quadro; o navegador amplia sem suavizar (image-rendering: pixelated).

Uso: python3 gerar_d6.py
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image

from gerar_dado import ARESTA, FRAMES, OSSO, SIZE
from geometria import OUTLINE, Mat, Vec, apply, axis_angle, matmul
from malha import IDENT, Malha, renderizar

FACES = 6
ESCALA = 11.0  # pixels por unidade do mundo (meia aresta = 1): o cubo mede uns 28 px de ponta a ponta
INCLINA = 0.45  # quanto a câmera vê o cubo de cima
GIRA = -0.35  # e de lado (negativo mostra a lateral direita)
# Posição de cada ponto na face da frente, em colunas e linhas de -1 a 1 (0,55 é o afastamento dos pontos).
GRADE = 0.55
PONTOS: dict[int, list[tuple[int, int]]] = {
    1: [(0, 0)],
    2: [(-1, 1), (1, -1)],
    3: [(-1, 1), (0, 0), (1, -1)],
    4: [(-1, 1), (1, 1), (-1, -1), (1, -1)],
    5: [(-1, 1), (1, 1), (0, 0), (-1, -1), (1, -1)],
    6: [(-1, 1), (1, 1), (-1, 0), (1, 0), (-1, -1), (1, -1)],
}


def pose() -> Mat:
    """A rotação do cubo pousado: a face da frente de cara para quem olha, inclinada para mostrar topo e lateral."""
    return matmul(axis_angle((1, 0, 0), INCLINA), axis_angle((0, 1, 0), GIRA))


def cubo(rot: Mat, escala: float) -> Image.Image:
    """Um quadro de SIZE pixels com o cubo girado por `rot` e de `escala` pixels por unidade."""
    malha = Malha()
    malha.caixa((IDENT, (0.0, 0.0, 0.0)), (0.0, 0.0, 0.0), (2.0, 2.0, 2.0), OSSO, por_face=True)
    return renderizar(malha, rot, SIZE, escala, arestas=ARESTA)


def pontos(n: int) -> list[tuple[int, int]]:
    """Os pixels (2 x 2 cada) dos pontos da face `n`, projetados na face da frente do cubo pousado."""
    rot = pose()
    achados = []
    for col, lin in PONTOS[n]:
        x, y, _ = apply(rot, (col * GRADE, lin * GRADE, 1.0))
        px, py = round(SIZE / 2 + x * ESCALA - 1), round(SIZE / 2 - y * ESCALA - 1)
        achados += [(px + dx, py + dy) for dx in (0, 1) for dy in (0, 1)]
    return achados


def pousados(destino: Path) -> None:
    """A folha das 6 faces; falha se um ponto sair da face da frente."""
    limpo = cubo(pose(), ESCALA)
    folha = Image.new("RGBA", (SIZE * FACES, SIZE), (0, 0, 0, 0))
    for n in range(1, FACES + 1):
        quadro = limpo.copy()
        for x, y in pontos(n):
            if quadro.getpixel((x, y))[3] == 0:
                raise SystemExit(f"o ponto da face {n} cai fora do cubo em ({x}, {y})")
            quadro.putpixel((x, y), (*OUTLINE, 255))
        folha.paste(quadro, ((n - 1) * SIZE, 0))
    folha.save(destino, optimize=True)
    print(f"{destino} ({folha.width}x{folha.height}, {FACES} faces)")


def voo(destino: Path) -> None:
    """A folha do voo: gira em torno de um eixo fixo, desacelera e cresce até o tamanho do cubo pousado."""
    base = pose()
    eixo: Vec = (0.6, 0.8, 0.2)
    folha = Image.new("RGBA", (SIZE * FRAMES, SIZE), (0, 0, 0, 0))
    for i in range(FRAMES):
        t = i / (FRAMES - 1)
        ease = 1 - (1 - t) ** 3
        lado = 16 + (SIZE - 16) * ease
        quadro = cubo(matmul(axis_angle(eixo, (1 - ease) * math.pi * 4), base), ESCALA * lado / SIZE)
        folha.paste(quadro, (i * SIZE, 0))
    folha.save(destino, optimize=True)
    print(f"{destino} ({folha.width}x{folha.height}, {FRAMES} quadros)")


def main() -> None:
    pasta = Path(__file__).resolve().parent.parent / "public" / "sprites"
    pousados(pasta / "d6.png")
    voo(pasta / "d6p.png")


if __name__ == "__main__":
    main()
