"""A pegada: os ângulos em que cada dedo envolve o dado, achados por cinemática inversa.

Uma curva só para todos os dedos não envolve o dado: os dedos passam por cima e ele sobra embaixo. Aqui, para cada dedo,
procura-se a flexão da base e do meio em que a polpa (o lado da palma) encosta na superfície do dado sem atravessá-la; a
ponta acompanha o meio com cerca de 2/3 da flexão, como na mão real. A ponta e a falange do meio pesam mais, para o dedo
descer pela frente e fechar por baixo. O polegar fecha por trás. A busca é em grade e depois refina em volta do melhor.
"""

from __future__ import annotations

import itertools
import math

from geometria import Vec
from malha import IDENT, Malha, Xf, compor, ponto
from mao_modelo import ALTURA, DEDOS, Angulos, base_do_dedo, falanges, polegar, rx

ACOPLA = 0.68  # flexão da ponta (DIP) como fração da do meio (PIP)
PESOS = ((0.4, 0.6), (1.0, 1.2), (1.4, 1.8))  # peso da polpa no meio e no fim de cada falange
RAIZ: Xf = (IDENT, (0.0, 0.0, 0.0))


def _grade(a: float, b: float, n: int) -> list[float]:
    return [a + (b - a) * i / (n - 1) for i in range(n)]


def _cadeia(base: Xf, angulos: Angulos, comprimento: float, meia_largura: float) -> tuple[list[tuple[Vec, float]], list[Vec]]:
    """Pontos da polpa ao longo do dedo, com peso, e pontos do eixo (o osso, que também não atravessa o dado)."""
    segs, larg = falanges(comprimento, meia_largura)
    xf = base
    polpa: list[tuple[Vec, float]] = []
    eixo: list[Vec] = []
    for k in range(3):
        xf = compor(xf, rx(angulos[k]), (0, 0, 0))
        r = (larg[k] + larg[k + 1]) / 2 * ALTURA
        for frac, peso in zip((0.5, 1.0), PESOS[k]):
            polpa.append((ponto(xf, (0, -r, segs[k] * frac)), peso))
            eixo.append(ponto(xf, (0, 0, segs[k] * frac)))
        xf = compor(xf, rx(0), (0, 0, segs[k]))
    return polpa, eixo


def _custo(polpa: list[tuple[Vec, float]], eixo: list[Vec], centro: Vec, raio: float) -> float:
    """Quanto a polpa foge da superfície do dado, com multa pesada para atravessá-lo."""
    custo = 0.0
    for p, peso in polpa:
        d = math.dist(p, centro)
        custo += peso * (d - raio) ** 2
        if d < raio - 0.01:
            custo += 40 * (raio - 0.01 - d) ** 2  # a polpa não entra no dado
    for p in eixo:
        d = math.dist(p, centro)
        if d < raio + 0.03:
            custo += 60 * (raio + 0.03 - d) ** 2  # nem o osso do dedo
    return custo


def dedos(centro: Vec, raio: float) -> list[Angulos]:
    """Os ângulos de cada um dos quatro dedos para o dado de `raio` em `centro` (no espaço da mão)."""
    saida = []
    for i, (_, _, comprimento, meia_largura, _, _) in enumerate(DEDOS):
        base = base_do_dedo(RAIZ, i, 0.0)

        def custo(a1: float, a2: float) -> float:
            return _custo(*_cadeia(base, (a1, a2, ACOPLA * a2), comprimento, meia_largura), centro, raio)

        melhor = min(itertools.product(_grade(0.0, 1.7, 35), _grade(0.0, 1.9, 39)), key=lambda a: custo(*a))
        c0, a0 = custo(*melhor), melhor
        passo = 0.05
        for _ in range(3):
            for b in itertools.product((a0[0] - passo, a0[0], a0[0] + passo), (a0[1] - passo, a0[1], a0[1] + passo)):
                c = custo(*b)
                if c < c0:
                    c0, a0 = c, b
            passo /= 2
        saida.append((round(a0[0], 3), round(a0[1], 3), round(ACOPLA * a0[1], 3)))
    return saida


def polegar_angulos(centro: Vec, raio: float) -> tuple[float, float]:
    """Flexão e adução do polegar para a polpa da ponta encostar no dado por trás."""

    def custo(f: float, a: float) -> float:
        d = math.dist(polegar(Malha(), RAIZ, f, a), centro)
        return (d - raio) ** 2 + (40 * (raio - 0.01 - d) ** 2 if d < raio - 0.01 else 0)

    f, a = min(itertools.product(_grade(0.0, 1.6, 17), _grade(0.0, 1.6, 17)), key=lambda p: custo(*p))
    return round(f, 3), round(a, 3)
