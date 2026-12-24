"""Gera o baú aberto e vazio (public/sprites/bau.png), no renderizador da mão, do dado e da vela, sem Blender.

É o desenho do estado vazio (`dv-state` com `chest`): um baú de madeira com ferragens de bronze, a tampa curva tombada
para trás e o fundo no escuro do contorno, sem nada dentro além de teias de aranha, na tampa, no vão e entre o baú e o chão. Um quadro só, parado, de 64 x 64; o navegador amplia sem
suavizar (image-rendering: pixelated).

Uso: python3 gerar_bau.py
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image

from geometria import OUTLINE, apply, axis_angle, matmul, tres_tons
from malha import IDENT, Malha, Xf, ponto, renderizar

SIZE = 64
ESCALA = 14.0  # pixels por unidade do mundo
ENQUADRA = (-1.5, 17.0)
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
CEDE = 0.6  # quanto o fio que liga dois outros cai para o canto da teia

Ponto = tuple[float, float]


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


def tela(x: float, y: float, z: float) -> tuple[float, float]:
    """O pixel do quadro em que cai um ponto do mundo."""
    v = apply(VISTA, (x, y, z))
    return SIZE / 2 + ENQUADRA[0] + v[0] * ESCALA, SIZE / 2 + ENQUADRA[1] - v[1] * ESCALA


def teia(img: Image.Image, canto: Ponto, pontas: list[Ponto], voltas: tuple[float, ...], raios: slice) -> None:
    """Uma teia: os fios saem do `canto` até as `pontas`, e cada volta liga um ao outro cedendo para o canto.

    `raios` diz quais fios desenhar: os que correm rente a uma borda do baú ficam de fora, porque a borda faz o papel deles.
    É desenhada por cima do quadro pronto: um fio tem 1 pixel, fino demais para o z-buffer não o picotar.
    """
    for ponta in pontas[raios]:
        _curva(img, canto, _entre(canto, ponta, 0.5), ponta)
    for r in voltas:
        for a, b in zip(pontas, pontas[1:], strict=False):
            _curva(img, _entre(canto, a, r), _entre(canto, _entre(a, b, 0.5), r * CEDE), _entre(canto, b, r))


def _entre(a: Ponto, b: Ponto, u: float) -> Ponto:
    return a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u


def _curva(img: Image.Image, a: Ponto, puxa: Ponto, b: Ponto) -> None:
    """Uma curva de `a` a `b`, puxada para `puxa`, com 1 pixel de espessura e sem degrau dobrado."""
    pontos: list[tuple[int, int]] = []
    for i in range(65):
        x, y = _entre(_entre(a, puxa, i / 64), _entre(puxa, b, i / 64), i / 64)
        novo = (round(x), round(y))
        if pontos and pontos[-1] == novo:
            continue
        if len(pontos) > 1 and max(abs(novo[0] - pontos[-2][0]), abs(novo[1] - pontos[-2][1])) == 1:
            pontos.pop()  # o canto da escada: sem ele, a diagonal fica fina
        pontos.append(novo)
    for ponto_ in pontos:
        img.putpixel(ponto_, (*FIO, 255))


def teias(img: Image.Image) -> None:
    """Uma na tampa e uma no vão, presas às bordas, e uma de cada lado, do baú ao chão."""
    x, y = tela(-L / 2 + E, A + 1.12, -P / 2 - 0.1)
    teia(img, (x, y), [(x, y + 12), (x + 8, y + 9), (x + 14, y + 2)], (0.5, 1), slice(1, 2))
    x, y = tela(L / 2 - E, A, -P / 2 + E)
    x -= 1
    teia(img, (x, y), [(x - 14, y - 3), (x - 12, y + 4), (x - 5, y + 6)], (0.55, 1), slice(1, 2))
    # Do lado direito, no canto de trás; do esquerdo, no da frente: são os que encostam no fundo da imagem.
    x, y = tela(L / 2, 0, -P / 2)
    y += 1
    teia(img, (x, y), [(x, y - 13), (x + 8, y - 8), (x + 12, y)], (0.5, 1), slice(1, 3))
    x, y = tela(-L / 2, 0, P / 2)
    x -= 1
    teia(img, (x, y), [(x, y - 10), (x - 6, y - 6), (x - 9, y)], (0.5, 1), slice(1, 3))


def main() -> None:
    malha = Malha()
    caixa(malha)
    tampa(malha)
    img = renderizar(malha, VISTA, SIZE, ESCALA, ENQUADRA)
    teias(img)
    borda = img.getbbox()
    assert borda is not None and min(borda[:2]) > 0 and max(borda[2:]) < SIZE, "o baú vaza do quadro"
    destino = Path(__file__).resolve().parent.parent / "public" / "sprites" / "bau.png"
    img.save(destino, optimize=True)
    print(f"{destino} ({img.width}x{img.height})")


if __name__ == "__main__":
    main()
