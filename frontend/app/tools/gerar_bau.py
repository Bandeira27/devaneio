"""Gera o baú aberto e vazio (public/sprites/bau.png), no renderizador da mão, do dado e da vela, sem Blender.

É o desenho do estado vazio (`dv-state` com `chest`): um baú de madeira com ferragens de bronze, a tampa curva tombada
para trás e o fundo no escuro do contorno, sem nada dentro além de duas teias de aranha nos cantos da tampa. Um quadro só, parado, de 48 x 48; o navegador amplia sem
suavizar (image-rendering: pixelated).

Uso: python3 gerar_bau.py
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw

from geometria import OUTLINE, apply, axis_angle, matmul, tres_tons
from malha import IDENT, Malha, Xf, ponto, renderizar

SIZE = 48
ESCALA = 14.0  # pixels por unidade do mundo
ENQUADRA = (-0.5, 14.0)
# Um pouco de lado e de cima: aparecem a frente, uma lateral na sombra e o vão vazio.
VISTA = matmul(axis_angle((1, 0, 0), 0.56), axis_angle((0, 1, 0), -0.36))
ABERTURA = axis_angle((1, 0, 0), -1.75)  # a tampa passa um pouco da vertical

MADEIRA = tres_tons("madeira")
BRONZE = tres_tons("bronze")
FIO = tres_tons("osso")[2]
DENTRO = (MADEIRA[2], MADEIRA[2], MADEIRA[2])
VAZIO = (OUTLINE, OUTLINE, OUTLINE)

L, A, P = 2.2, 0.86, 1.2  # largura, altura e profundidade da caixa
E = 0.1  # espessura das tábuas
CINTAS = (-0.72, 0.72)  # onde passam as cintas de bronze, no x
ARCO = 0.42  # a altura da curva da tampa
GOMOS = 6  # faces da curva


def caixa(malha: Malha) -> None:
    """A caixa sem tampa: quatro paredes, o fundo escuro, a borda e as cintas de bronze."""
    xf: Xf = (IDENT, (0.0, 0.0, 0.0))
    meio = A / 2
    malha.caixa(xf, (0, meio, P / 2 - E / 2), (L, A, E), MADEIRA)
    malha.caixa(xf, (0, meio, -P / 2 + E / 2), (L, A, E), MADEIRA)
    for lado in (-1, 1):
        malha.caixa(xf, (lado * (L / 2 - E / 2), meio, 0), (E, A, P), MADEIRA)
        malha.caixa(xf, (lado * (L / 2 - E - 0.01), meio - 0.05, 0), (0.02, A - 0.1, P - 2 * E), DENTRO)
    malha.caixa(xf, (0, meio - 0.05, -P / 2 + E + 0.01), (L - 2 * E, A - 0.1, 0.02), DENTRO)
    malha.caixa(xf, (0, A * 0.6, 0), (L - 2 * E, 0.04, P - 2 * E), VAZIO)
    # A borda: quatro ripas de bronze em volta do vão.
    for z in (P / 2 - E / 2, -P / 2 + E / 2):
        malha.caixa(xf, (0, A, z), (L + 0.04, 0.1, E + 0.04), BRONZE)
    for x in (L / 2 - E / 2, -L / 2 + E / 2):
        malha.caixa(xf, (x, A, 0), (E + 0.04, 0.1, P), BRONZE)
    for x in CINTAS:
        malha.caixa(xf, (x, meio, P / 2), (0.16, A, 0.06), BRONZE)
    malha.caixa(xf, (0, A - 0.16, P / 2 + 0.02), (0.36, 0.36, 0.08), BRONZE)
    malha.caixa(xf, (0, A - 0.19, P / 2 + 0.07), (0.1, 0.16, 0.04), VAZIO)


def tampa(malha: Malha) -> None:
    """A tampa curva e oca, presa atrás: gomos ao longo do arco, as duas pontas e as cintas, que continuam as da caixa."""
    xf: Xf = (ABERTURA, (0.0, A + 0.05, -P / 2))
    pontos = []
    for i in range(GOMOS + 1):
        th = math.pi * i / GOMOS
        pontos.append((ARCO * math.sin(th) + 0.06, P / 2 - P / 2 * math.cos(th)))
    for (y0, z0), (y1, z1) in zip(pontos, pontos[1:], strict=False):
        gira = axis_angle((1, 0, 0), -math.atan2(y1 - y0, z1 - z0))
        comprimento = math.hypot(y1 - y0, z1 - z0) + 0.03
        gomo: Xf = (matmul(xf[0], gira), ponto(xf, (0, (y0 + y1) / 2, (z0 + z1) / 2)))
        malha.caixa(gomo, (0, 0, 0), (L, 0.06, comprimento), MADEIRA)
        malha.caixa(gomo, (0, -0.04, 0), (L - 0.1, 0.02, comprimento), DENTRO)
        for x in CINTAS:
            malha.caixa(gomo, (x, 0.02, 0), (0.16, 0.08, comprimento), BRONZE)
        for lado in (-1, 1):  # a ponta: uma ripa do chão da tampa até o gomo
            alto = (y0 + y1) / 2
            malha.caixa(xf, (lado * (L / 2 - E / 2), alto / 2, (z0 + z1) / 2), (E, alto, abs(z1 - z0) + 0.02), MADEIRA)
    for z in (0.05, P - 0.05):
        malha.caixa(xf, (0, 0.03, z), (L + 0.04, 0.1, 0.1), BRONZE)
    for lado in (-1, 1):
        malha.caixa(xf, (lado * (L / 2 - E / 2), 0.03, P / 2), (E + 0.04, 0.1, P), BRONZE)


def teia(img: Image.Image, lado: int, raio: float, voltas: tuple[float, ...]) -> None:
    """Uma teia no canto de cima da tampa (`lado` -1 é o esquerdo): um fio que sai do canto e os que o cruzam.

    `voltas` são os fios que cruzam, em fração do raio: a teia pequena só comporta um, com dois vira borrão.
    É desenhada por cima do quadro pronto: um fio tem 1 pixel, fino demais para o z-buffer não o picotar.
    """
    tampa_xf: Xf = (ABERTURA, (0.0, A + 0.05, -P / 2))
    canto = (lado * (L / 2 - E), P - 0.1)

    def tela(angulo: float, r: float) -> tuple[int, int]:
        x = canto[0] - lado * r * math.cos(angulo)
        z = canto[1] - r * math.sin(angulo)
        v = apply(VISTA, ponto(tampa_xf, (x, 0.0, z)))
        return (
            math.floor(SIZE / 2 + ENQUADRA[0] + v[0] * ESCALA),
            math.floor(SIZE / 2 + ENQUADRA[1] - v[1] * ESCALA),
        )

    pincel = ImageDraw.Draw(img)
    angulos = (0.0, math.pi / 4, math.pi / 2)
    pincel.line([tela(angulos[1], 0.0), tela(angulos[1], raio)], fill=(*FIO, 255))
    for r in (raio * v for v in voltas):
        # O fio entre dois raios cede para o canto: por isso o do meio fica mais perto dele.
        pincel.line([tela(a, r * (0.8 if a == angulos[1] else 1)) for a in angulos], fill=(*FIO, 255))


def main() -> None:
    malha = Malha()
    caixa(malha)
    tampa(malha)
    img = renderizar(malha, VISTA, SIZE, ESCALA, ENQUADRA)
    teia(img, -1, 0.86, (0.45, 0.95))
    teia(img, 1, 0.5, (0.9,))
    borda = img.getbbox()
    assert borda is not None and min(borda[:2]) > 0 and max(borda[2:]) < SIZE, "o baú vaza do quadro"
    destino = Path(__file__).resolve().parent.parent / "public" / "sprites" / "bau.png"
    img.save(destino, optimize=True)
    print(f"{destino} ({img.width}x{img.height})")


if __name__ == "__main__":
    main()
