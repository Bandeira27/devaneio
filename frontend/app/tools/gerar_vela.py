"""Gera a vela que se apaga (public/sprites/vela.png), no renderizador da mão e do dado, sem Blender.

A vela é um pires largo de bronze com uma vela curta e grossa de osso, cera escorrendo e uma poça no pires, e um
pavio no escuro do contorno. A chama é uma gota no vermelho de `manga`, com um
miolo claro do osso. A folha tem 8 quadros: 0 e 1 são a chama acesa tremendo, 2 e 3 a chama que encolhe até virar brasa,
4 a 6 a fumaça que sobe e se desfaz, e 7 é a vela apagada com a brasa ainda no pavio, que serve de quadro parado com
movimento reduzido: apagou, mas ainda dá para acender de novo. Quadros de 48 x 48, todos com a base na mesma linha de
chão; o navegador amplia sem suavizar (image-rendering: pixelated).

Uso: python3 gerar_vela.py
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image

from geometria import OUTLINE, axis_angle, tres_tons
from malha import IDENT, Malha, renderizar

SIZE = 48
FRAMES = 8
ESCALA = 17  # pixels por unidade do mundo
ENQUADRA = (0.0, 15.0)  # a base do castiçal (a origem) fica a 39 px do topo
INCLINA = axis_angle((1, 0, 0), 0.32)  # a câmera olha de cima, para ver o pires e a poça
BRONZE = tres_tons("bronze")
OSSO = tres_tons("osso")
MANGA = tres_tons("manga")
CHAMA = (MANGA[0], MANGA[0], MANGA[0])
MIOLO = (OSSO[0], OSSO[0], OSSO[0])
BRASA = (MANGA[1], MANGA[1], MANGA[1])
FUMACA = (OSSO[2], OSSO[2], OSSO[2])
PAVIO = (OUTLINE, OUTLINE, OUTLINE)
# O torno é feito ao longo do z da peça; girar -90 graus em x o põe em pé (z vira y).
EM_PE = axis_angle((1, 0, 0), -math.pi / 2)
PIRES = [  # (z, cx, cy, meia-largura, meia-altura): base, aba larga com borda e o assento da vela
    (0.0, 0, 0, 0.42, 0.42),
    (0.06, 0, 0, 0.42, 0.42),
    (0.08, 0, 0, 0.78, 0.78),
    (0.16, 0, 0, 0.78, 0.78),
    (0.2, 0, 0, 0.7, 0.7),
    (0.24, 0, 0, 0.36, 0.36),
]
VELA = [(0.24, 0, 0, 0.31, 0.31), (0.9, 0, 0, 0.31, 0.31), (0.96, 0, 0, 0.27, 0.27)]  # curta e grossa
TOPO = 0.96  # a altura do topo da vela


def vela_base() -> Malha:
    """O pires, a vela, a cera e o pavio: o que não muda de quadro para quadro."""
    malha = Malha()
    xf = (EM_PE, (0.0, 0.0, 0.0))
    ident = (IDENT, (0.0, 0.0, 0.0))
    malha.secoes(xf, PIRES, BRONZE)
    malha.secoes(xf, VELA, OSSO)
    # A cera: uma poça no pires e duas escorridas na frente da vela.
    malha.elipsoide(ident, (-0.35, 0.28, 0.36), (0.2, 0.05, 0.14), OSSO)
    malha.elipsoide(ident, (-0.22, 0.72, 0.24), (0.09, 0.2, 0.09), OSSO)
    malha.elipsoide(ident, (0.12, 0.8, 0.28), (0.08, 0.13, 0.08), OSSO)
    malha.caixa(ident, (0.0, TOPO + 0.05, 0.0), (0.06, 0.12, 0.06), PAVIO)
    return malha


def quadro(i: int) -> Image.Image:
    """O quadro `i`: a vela com a chama, a brasa ou a fumaça que aquele momento pede."""
    malha = vela_base()
    xf = (IDENT, (0.0, 0.0, 0.0))
    ponta = TOPO + 0.1
    if i in (0, 1):  # acesa, tremendo: a gota e o miolo claro, um pouco à frente
        dx, ry = (0.0, 0.42) if i == 0 else (0.06, 0.36)
        malha.elipsoide(xf, (dx, ponta + ry * 0.85, 0.0), (0.19, ry, 0.19), CHAMA, nivel=1)
        malha.elipsoide(xf, (dx, ponta + ry * 0.55, 0.12), (0.08, ry * 0.45, 0.08), MIOLO)
    elif i == 2:  # encolhendo e inclinada
        malha.elipsoide(xf, (0.05, ponta + 0.16, 0.0), (0.14, 0.22, 0.14), CHAMA, nivel=1)
    elif i == 3:  # quase brasa
        malha.elipsoide(xf, (0.0, ponta + 0.06, 0.0), (0.08, 0.1, 0.08), BRASA)
    elif i in (4, 5, 6):  # fumaça: sobe, abre e some (menos e menores a cada quadro)
        malha.elipsoide(xf, (0.0, ponta + 0.04, 0.0), (0.06, 0.06, 0.06), BRASA)
        andar = i - 4
        for k in range(3 - andar):
            malha.elipsoide(
                xf,
                (0.08 * math.sin(1.7 * k + andar) * (1 + andar), ponta + 0.22 + 0.2 * k + 0.14 * andar, 0.0),
                (0.12 - 0.02 * andar, 0.13 - 0.02 * andar, 0.12 - 0.02 * andar),
                FUMACA,
            )
    else:  # apagada: só a brasa no pavio
        malha.elipsoide(xf, (0.0, ponta + 0.04, 0.0), (0.06, 0.06, 0.06), BRASA)
    img = renderizar(malha, INCLINA, SIZE, ESCALA, ENQUADRA)
    caixa = img.getbbox()
    assert caixa is not None and caixa[0] > 0 and caixa[1] > 0 and caixa[2] < SIZE, "a vela vaza do quadro"
    return img


def main() -> None:
    folha = Image.new("RGBA", (SIZE * FRAMES, SIZE), (0, 0, 0, 0))
    for i in range(FRAMES):
        folha.paste(quadro(i), (i * SIZE, 0))
    destino = Path(__file__).resolve().parent.parent / "public" / "sprites" / "vela.png"
    folha.save(destino, optimize=True)
    print(f"{destino} ({folha.width}x{folha.height}, {FRAMES} quadros)")


if __name__ == "__main__":
    main()
