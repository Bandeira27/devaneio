"""Gera o peão de bronze que tomba (public/sprites/peao.png), no renderizador da mão e do dado, sem Blender.

O peão é um torno (base, corpo que afina, colar) com uma esfera por cabeça, em três tons do bronze. A folha tem 8 quadros
de um tombo de 90 graus de lado, em torno da borda da base: o quadro 0 é o peão em pé e o 7 é ele deitado, que serve de
quadro parado com movimento reduzido. A queda acelera (o ângulo cresce com o quadrado do tempo) e não quica. Quadros
de 32 x 32; o navegador amplia sem suavizar (image-rendering: pixelated).

Uso: python3 gerar_peao.py
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image

from geometria import axis_angle, matmul, tres_tons
from malha import IDENT, Malha, renderizar

SIZE = 32
FRAMES = 8
ESCALA = 11  # pixels por unidade do mundo
RAIO_BASE = 0.55
ENQUADRA = (-3.5, 10.0)  # a borda da base (o pivô do tombo) fica a 12,5 px da esquerda e a 26 px do topo
INCLINA = 0.35  # a câmera olha um pouco de cima
BRONZE = tres_tons("bronze")
# O torno é feito ao longo do z da peça; girar -90 graus em x o põe em pé (z vira y).
EM_PE = axis_angle((1, 0, 0), -math.pi / 2)
# (z, cx, cy, meia-largura, meia-altura): base larga, corpo que afina, colar e pescoço.
PERFIL = [
    (0.0, 0, 0, RAIO_BASE, RAIO_BASE),
    (0.14, 0, 0, RAIO_BASE, RAIO_BASE),
    (0.16, 0, 0, 0.40, 0.40),
    (0.55, 0, 0, 0.22, 0.22),
    (0.92, 0, 0, 0.16, 0.16),
    (0.95, 0, 0, 0.31, 0.31),
    (1.05, 0, 0, 0.31, 0.31),
    (1.08, 0, 0, 0.17, 0.17),
]


def peao() -> Malha:
    """O peão em pé, com o pivô do tombo (a borda direita da base) na origem."""
    malha = Malha()
    xf = (IDENT, (-RAIO_BASE, 0.0, 0.0))
    malha.secoes((EM_PE, xf[1]), PERFIL, BRONZE)
    malha.elipsoide(xf, (0.0, 1.32, 0.0), (0.27, 0.27, 0.27), BRONZE, nivel=1)
    return malha


def main() -> None:
    malha = peao()
    folha = Image.new("RGBA", (SIZE * FRAMES, SIZE), (0, 0, 0, 0))
    for i in range(FRAMES):
        angulo = (math.pi / 2) * (i / (FRAMES - 1)) ** 2
        rot = matmul(axis_angle((1, 0, 0), INCLINA), axis_angle((0, 0, 1), -angulo))
        folha.paste(renderizar(malha, rot, SIZE, ESCALA, ENQUADRA), (i * SIZE, 0))
    destino = Path(__file__).resolve().parent.parent / "public" / "sprites" / "peao.png"
    folha.save(destino, optimize=True)
    print(f"{destino} ({folha.width}x{folha.height}, {FRAMES} quadros)")


if __name__ == "__main__":
    main()
