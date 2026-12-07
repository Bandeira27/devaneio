"""Gera as molduras em pixel da identidade (src/styles/frames/*.png), sem arte externa.

Só a borda é desenhada: o miolo é transparente, então a cor da superfície vem sempre dos tokens
(`--dv-surface-*`, `--dv-accent`) e as molduras servem a qualquer variante. Uso em `border-image`
(`primitives.css`): painel com fatia de 8 px e botão com fatia de 4 px, ambos ampliados 2x.
Determinístico: a mesma semente gera os mesmos pixels. Ferramenta de desenvolvimento (Pillow), fora do runtime.

Uso: python3 tools/gerar_molduras.py
"""

from __future__ import annotations

import random
from pathlib import Path

from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "src" / "styles" / "frames"
Rgba = tuple[int, int, int, int]

OUTLINE: Rgba = (14, 12, 9, 255)
GOLD_HI: Rgba = (217, 191, 132, 255)
GOLD: Rgba = (184, 151, 90, 255)
GOLD_LO: Rgba = (122, 98, 56, 255)
SEAM: Rgba = (36, 28, 20, 255)
LEATHER: Rgba = (58, 47, 35, 255)
LEATHER_HI: Rgba = (74, 61, 45, 255)
SHADOW: Rgba = (23, 19, 14, 255)
LIGHT: Rgba = (255, 255, 255, 46)  # bisel do botão: translúcido, serve a qualquer cor de face
DARK: Rgba = (0, 0, 0, 77)
CLEAR: Rgba = (0, 0, 0, 0)


def jitter(base: Rgba, rng: random.Random, amount: int) -> Rgba:
    d = rng.randint(-amount, amount)
    r, g, b, _ = (max(0, min(255, c + d)) for c in base)
    return (r, g, b, base[3])


def painel(destino: Path, invertido: bool = False, semente: int = 7) -> None:
    """Moldura 32x32, fatia de 8: aro de bronze com bisel, tira de couro e rebite em cada quina."""
    rng = random.Random(semente)
    n = 32
    img = Image.new("RGBA", (n, n), CLEAR)
    alto, baixo = (GOLD_LO, GOLD_HI) if invertido else (GOLD_HI, GOLD_LO)
    meio_a, meio_b = (GOLD_LO, GOLD) if invertido else (GOLD, GOLD_LO)
    for y in range(n):
        for x in range(n):
            d = min(x, y, n - 1 - x, n - 1 - y)
            if d >= 8:
                continue
            cima_esq = min(x, y) <= min(n - 1 - x, n - 1 - y)
            if d == 0:
                cor = OUTLINE
            elif d == 1:
                cor = alto if cima_esq else baixo
            elif d == 2:
                cor = meio_a if cima_esq else meio_b
            elif d == 3:
                cor = SEAM
            elif d in (4, 5, 6):
                cor = jitter(LEATHER_HI if (d == 4 and cima_esq) else LEATHER, rng, 3)
            else:
                cor = SHADOW
            img.putpixel((x, y), cor)
    for cx, cy in ((3, 3), (n - 4, 3), (3, n - 4), (n - 4, n - 4)):
        rebite(img, cx, cy)
    img.save(destino)


def rebite(img: Image.Image, cx: int, cy: int) -> None:
    """Rebite dourado de 5x5 com brilho no canto de cima e sombra embaixo."""
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            if abs(dx) == 2 and abs(dy) == 2:
                continue
            if max(abs(dx), abs(dy)) == 2:
                cor = OUTLINE
            elif dx + dy <= -1:
                cor = GOLD_HI
            elif dx + dy >= 1:
                cor = GOLD_LO
            else:
                cor = GOLD
            img.putpixel((cx + dx, cy + dy), cor)


def botao(destino: Path, apertado: bool = False) -> None:
    """Botão 16x16, fatia de 4: aro de bronze, bisel translúcido de 1 px e miolo transparente."""
    n = 16
    img = Image.new("RGBA", (n, n), CLEAR)
    cima, fundo = (DARK, LIGHT) if apertado else (LIGHT, DARK)
    for y in range(n):
        for x in range(n):
            d = min(x, y, n - 1 - x, n - 1 - y)
            if d >= 4:
                continue
            cima_esq = min(x, y) <= min(n - 1 - x, n - 1 - y)
            if d == 0:
                cor = GOLD
            elif d == 1:
                cor = OUTLINE
            else:
                cor = (cima if cima_esq else fundo) if d == 2 else CLEAR
            img.putpixel((x, y), cor)
    img.save(destino)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    painel(OUT / "painel.png")
    painel(OUT / "leitura.png", invertido=True, semente=9)
    botao(OUT / "botao.png")
    botao(OUT / "botao-baixo.png", apertado=True)
    print("molduras geradas em", OUT)


if __name__ == "__main__":
    main()
