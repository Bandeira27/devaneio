"""A malha da mão que lança o dado: proporções de mão de verdade, ainda low poly.

Palma para baixo: +z aponta os dedos, +y é o dorso, -y a palma. Antebraço na manga com punho de bronze; pulso estreito e
grosso que alarga e afina até os nós; eminências tenar e hipotenar; quatro dedos de três falanges (45/30/25 % do
comprimento) com nós arredondados e unha; polegar com metacarpo saindo do pulso pelo lado do indicador. Quem dá os
ângulos de cada junta é a animação (`gerar_mao.py`) ou a pegada (`mao_pegada.py`); aqui só se monta a forma.
"""

from __future__ import annotations

from geometria import Vec, axis_angle, matmul, tres_tons
from malha import Malha, Xf, compor, ponto

PELE = tres_tons("pele")
MANGA = tres_tons("manga")
BRONZE = tres_tons("bronze")
UNHA = (PELE[0], PELE[0], PELE[1])  # o tom claro da pele, com uma sombra mais curta
ALTURA = 0.82  # a falange é mais larga que alta

Angulos = tuple[float, float, float]  # flexão da base (MCP), do meio (PIP) e da ponta (DIP), em radianos


def rx(a: float) -> tuple[Vec, Vec, Vec]:
    return axis_angle((1, 0, 0), a)


def ry(a: float) -> tuple[Vec, Vec, Vec]:
    return axis_angle((0, 1, 0), a)


def rz(a: float) -> tuple[Vec, Vec, Vec]:
    return axis_angle((0, 0, 1), a)


# x e z da base (o arco dos nós), comprimento, meia-largura, abertura e quanto o dedo fecha a mais que o indicador
DEDOS = (
    (-0.235, 0.385, 0.62, 0.074, -0.11, 1.00),  # indicador
    (-0.078, 0.415, 0.68, 0.077, -0.03, 1.04),  # médio
    (0.078, 0.395, 0.64, 0.072, 0.05, 1.09),  # anelar
    (0.225, 0.345, 0.50, 0.062, 0.14, 1.16),  # mínimo
)


def base_do_dedo(raiz: Xf, i: int, abertura: float) -> Xf:
    """Onde o dedo `i` nasce, girado para fora conforme a mão se abre."""
    x, z, _, _, ab, _ = DEDOS[i]
    return compor(raiz, ry(ab * (0.4 + abertura)), (x, 0.0, z))


def falanges(comprimento: float, meia_largura: float) -> tuple[tuple[float, float, float], tuple[float, float, float, float]]:
    """O comprimento das três falanges (45/30/25 %) e a meia-largura na base de cada uma e na ponta.

    A pegada (`mao_pegada.py`) mede com as mesmas proporções com que a malha desenha, ou o dedo atravessaria o dado.
    """
    segs = (0.45 * comprimento, 0.30 * comprimento, 0.25 * comprimento)
    larg = (meia_largura, meia_largura * 0.90, meia_largura * 0.80, meia_largura * 0.66)
    return segs, larg


def dedo(m: Malha, base: Xf, angulos: Angulos, comprimento: float, meia_largura: float) -> None:
    """Três falanges que afinam, com nós e ponta arredondados e unha."""
    segs, larg = falanges(comprimento, meia_largura)
    m.elipsoide(base, (0, 0.005, 0), (larg[0] * 1.12, larg[0] * 0.95, larg[0] * 1.1), PELE, 1)
    xf = base
    for k in range(3):
        xf = compor(xf, rx(angulos[k]), (0, 0, 0))
        w0, w1 = larg[k], larg[k + 1]
        if k < 2:
            meio = (segs[k] * 0.5, 0, 0.004, w0 * 0.93, w0 * ALTURA * 0.9)
            m.secoes(xf, [(0, 0, 0, w0, w0 * ALTURA), meio, (segs[k], 0, 0, w1 * 1.02, w1 * ALTURA)], PELE, tampa=False)
            xf = compor(xf, rx(0), (0, 0, segs[k]))
            m.elipsoide(xf, (0, 0.004, 0), (w1 * 1.06, w1 * ALTURA * 1.08, w1 * 1.0), PELE, 1)
        else:
            m.secoes(xf, [(0, 0, 0, w0, w0 * ALTURA), (segs[k] * 0.7, 0, 0, w1, w1 * ALTURA)], PELE, tampa=False)
            m.elipsoide(xf, (0, -0.004, segs[k] * 0.7), (w1, w1 * ALTURA, w1 * 1.25), PELE, 1)
            m.caixa(xf, (0, w1 * ALTURA * 0.92, segs[k] * 0.62), (w1 * 1.25, 0.018, segs[k] * 0.62), UNHA)


def polegar(m: Malha, raiz: Xf, flexao: float, aducao: float) -> Vec:
    """Metacarpo girado para a palma, duas falanges e unha; devolve a polpa da ponta, no mundo."""
    base = compor(raiz, matmul(ry(-0.66 + 0.50 * aducao), matmul(rz(0.80), rx(0.12 + 0.40 * aducao))), (-0.21, -0.06, -0.30))
    w = 0.095
    m.secoes(base, [(0, 0, 0, w * 1.25, w * 1.05), (0.16, 0, 0, w * 1.15, w), (0.30, 0, 0, w * 1.02, w * 0.9)], PELE)
    j1 = compor(base, rx(flexao * 0.55), (0, 0, 0.30))
    m.elipsoide(j1, (0, 0, 0), (w * 1.05, w * 0.95, w * 1.0), PELE, 1)
    m.secoes(j1, [(0, 0, 0, w, w * 0.86), (0.19, 0, 0, w * 0.9, w * 0.78)], PELE, tampa=False)
    j2 = compor(j1, rx(flexao * 0.85), (0, 0, 0.19))
    m.elipsoide(j2, (0, 0, 0), (w * 0.92, w * 0.8, w * 0.9), PELE, 1)
    m.secoes(j2, [(0, 0, 0, w * 0.9, w * 0.78), (0.13, 0, 0, w * 0.8, w * 0.68)], PELE, tampa=False)
    m.elipsoide(j2, (0, -0.005, 0.13), (w * 0.8, w * 0.68, w * 1.05), PELE, 1)
    m.caixa(j2, (0, w * 0.66, 0.11), (w * 1.05, 0.018, 0.13), UNHA)
    return ponto(j2, (0, -w * 0.3, 0.17))


def mao(m: Malha, raiz: Xf, dedos: list[Angulos], flexao_polegar: float, aducao_polegar: float, abertura: float) -> None:
    """A mão inteira, do antebraço às unhas, com os ângulos de cada dedo e do polegar."""
    secoes_manga = [(-1.55, 0, 0, 0.27, 0.22), (-0.95, 0, 0, 0.31, 0.25), (-0.82, 0, 0, 0.35, 0.28), (-0.66, 0, 0, 0.35, 0.28)]
    m.secoes(raiz, secoes_manga, MANGA)
    m.secoes(raiz, [(-0.67, 0, 0, 0.30, 0.22), (-0.50, 0, 0, 0.30, 0.22)], BRONZE)
    m.secoes(raiz, [(-0.53, 0, 0, 0.32, 0.24), (-0.46, 0, 0, 0.32, 0.24)], BRONZE)
    palma = [
        (-0.50, 0.00, 0.00, 0.215, 0.135),
        (-0.30, 0.00, -0.005, 0.245, 0.140),
        (-0.05, 0.005, 0.00, 0.300, 0.128),
        (0.22, 0.005, 0.005, 0.318, 0.108),
        (0.36, 0.010, 0.012, 0.305, 0.090),
    ]
    m.secoes(raiz, palma, PELE)  # estreita e grossa no pulso, larga e fina nos nós
    m.elipsoide(raiz, (-0.15, -0.075, -0.17), (0.13, 0.085, 0.22), PELE, 1)  # tenar (base do polegar)
    m.elipsoide(raiz, (0.19, -0.065, -0.06), (0.10, 0.07, 0.27), PELE, 1)  # hipotenar
    m.elipsoide(raiz, (0.0, -0.06, 0.28), (0.27, 0.06, 0.09), PELE, 1)  # almofada sob os dedos
    for i, angulos in enumerate(dedos):
        _, _, comprimento, meia_largura, _, _ = DEDOS[i]
        dedo(m, base_do_dedo(raiz, i, abertura), angulos, comprimento, meia_largura)
    polegar(m, raiz, flexao_polegar, aducao_polegar)
