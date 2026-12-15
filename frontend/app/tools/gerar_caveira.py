"""Gera a caveira de osso que cai, quica, rola e fica torta (public/sprites/caveira.png), no renderizador da mão e do dado.

A caveira é um crânio (elipsoide), uma mandíbula e uma fileira de dentes (caixas), com órbitas e nariz no escuro do
contorno. A folha tem 11 quadros, todos pousados na mesma linha de chão: 0 é a caveira caindo, reta, com o queixo um pouco
levantado; 1 é o impacto, achatada e mais larga; 2 a 5 são a rolada (ela tomba de lado, passa do ponto e volta um pouco);
6, 7 e 8 são as três pousadas (torta, de costas com o rosto para cima e deitada de lado), uma para cada caveira que cai
na mesma rodada, para nenhuma terminar igual à outra; a 6 serve de quadro parado com movimento reduzido. Os quadros 9 e 10 são a de costas se inclinando para trás aos poucos
(ela não tomba de lado antes: cai, bate e vai olhando para cima). O quique e o deslocamento são do CSS
(`translate`); os quadros só dizem como a caveira está. Quadros de 48 x 48; o navegador amplia sem suavizar
(image-rendering: pixelated).

Uso: python3 gerar_caveira.py
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image

from geometria import OUTLINE, Mat, axis_angle, matmul, tres_tons
from malha import IDENT, Malha, renderizar

SIZE = 48
FRAMES = 11
ESCALA = 22  # pixels por unidade do mundo
CHAO = 44  # a linha de chão: o último pixel da caveira, em todos os quadros
OSSO = tres_tons("osso")
ESCURO = (OUTLINE, OUTLINE, OUTLINE)
XF = (IDENT, (0.0, 0.0, 0.0))


def caveira() -> Malha:
    """A caveira de frente (a frente é +z), centrada na origem."""
    malha = Malha()
    malha.elipsoide(XF, (0.0, 0.18, 0.0), (0.82, 0.78, 0.78), OSSO, nivel=1)  # o crânio
    malha.caixa(XF, (0.0, -0.58, 0.12), (0.62, 0.30, 0.52), OSSO)  # a mandíbula
    for x in (-0.20, -0.07, 0.07, 0.20):  # os dentes: faixas no escuro, na frente da mandíbula
        malha.caixa(XF, (x, -0.58, 0.385), (0.03, 0.20, 0.02), ESCURO)
    for x in (-0.31, 0.31):  # as órbitas
        malha.caixa(XF, (x, 0.12, 0.70), (0.28, 0.28, 0.07), ESCURO)
    malha.caixa(XF, (0.0, -0.14, 0.72), (0.12, 0.17, 0.06), ESCURO)  # o nariz
    return malha


def quadro(malha: Malha, pitch: float, achata: float, rolo: float, giro: float) -> Image.Image:
    """Um quadro: a caveira inclinada `pitch`, virada `giro`, tombada `rolo` graus, achatada por `achata`, apoiada no chão."""
    inclina = matmul(axis_angle((1, 0, 0), pitch), axis_angle((0, 1, 0), giro))
    achatamento: Mat = ((1 / achata, 0.0, 0.0), (0.0, achata, 0.0), (0.0, 0.0, 1.0))
    rot = matmul(achatamento, matmul(axis_angle((0, 0, 1), -math.radians(rolo)), inclina))
    base = renderizar(malha, rot, SIZE, ESCALA, (0.0, 0.0)).getbbox()
    assert base is not None
    img = renderizar(malha, rot, SIZE, ESCALA, (0.0, CHAO - (base[3] - 1)))
    caixa = img.getbbox()
    assert caixa is not None and caixa[0] > 0 and caixa[2] < SIZE, "a caveira vaza do quadro"
    return img


# (pitch, achatamento, rolo em graus, giro): caindo, impacto, quatro da rolada e as três pousadas possíveis.
POSES = (
    (0.12, 1.0, 0, 0.0),
    (-0.22, 0.84, 0, 0.0),
    (-0.22, 1.0, 30, 0.10),
    (-0.22, 1.0, 62, 0.18),
    (-0.22, 1.0, 82, 0.22),
    (-0.22, 1.0, 58, 0.26),
    (-0.22, 1.0, 34, 0.30),  # 6: caída e torta
    (0.62, 1.0, -9, -0.16),  # 7: de costas, o rosto virado para cima
    (-0.10, 1.0, 88, 0.20),  # 8: deitada de lado
    (0.10, 1.0, -3, -0.06),  # 9 e 10: a de costas se inclinando para trás, aos poucos, até o quadro 7
    (0.38, 1.0, -6, -0.12),
)


def main() -> None:
    malha = caveira()
    folha = Image.new("RGBA", (SIZE * FRAMES, SIZE), (0, 0, 0, 0))
    for i, pose in enumerate(POSES):
        folha.paste(quadro(malha, *pose), (i * SIZE, 0))
    destino = Path(__file__).resolve().parent.parent / "public" / "sprites" / "caveira.png"
    folha.save(destino, optimize=True)
    print(f"{destino} ({folha.width}x{folha.height}, {FRAMES} quadros)")


if __name__ == "__main__":
    main()
