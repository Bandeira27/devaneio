"""Gera o sprite sheet do d20 low-poly (public/sprites/d20.png) sem Blender nem numpy.

Renderizador de software mínimo: icosaedro, sombreamento chapado em três tons, contorno de 1 pixel, 16 quadros
de uma rolagem que desacelera e termina com uma face virada para a câmera (a que recebe o número do motor).
Tudo em 48 x 48 por quadro; o navegador amplia sem suavizar (image-rendering: pixelated).

Uso: python3 gerar_dado.py
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw

from geometria import (
    OUTLINE,
    T,
    VERTS,
    Mat,
    Vec,
    apply,
    axis_angle,
    cross,
    dot,
    matmul,
    norm,
    outward_faces,
    sub,
    tres_tons,
)

SIZE = 48
FRAMES = 16
LIGHT_TONE, MID_TONE, DARK_TONE = tres_tons("osso")
LIGHT_DIR = (-0.25, 0.4, 0.88)


def final_pose(faces: list[tuple[int, int, int]]) -> Mat:
    """Rotação que põe a face 0 de frente para a câmera, com o triângulo de ponta para cima."""
    a, b, c = faces[0]
    n = norm(cross(sub(VERTS[b], VERTS[a]), sub(VERTS[c], VERTS[a])))
    z: Vec = (0.0, 0.0, 1.0)
    eixo = cross(n, z)
    if math.sqrt(dot(eixo, eixo)) < 1e-9:
        alinha = axis_angle((0, 0, 1), 0)
    else:
        alinha = axis_angle(eixo, math.acos(max(-1.0, min(1.0, dot(n, z)))))
    topo = apply(alinha, VERTS[a])
    giro = math.pi / 2 - math.atan2(topo[1], topo[0])
    return matmul(axis_angle((0, 0, 1), giro), alinha)


def render(rot: Mat, faces: list[tuple[int, int, int]], size: int = SIZE) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    escala = size * 0.5 / math.sqrt(1 + T * T) * 0.94
    visiveis = []
    for a, b, c in faces:
        pa, pb, pc = (apply(rot, VERTS[i]) for i in (a, b, c))
        n = norm(cross(sub(pb, pa), sub(pc, pa)))
        if n[2] <= 0:
            continue
        zc = (pa[2] + pb[2] + pc[2]) / 3
        visiveis.append((zc, n, (pa, pb, pc)))
    for _, n, pts in sorted(visiveis, key=lambda t: t[0]):
        luz = dot(n, norm(LIGHT_DIR))
        tom = LIGHT_TONE if luz > 0.7 else MID_TONE if luz > 0.35 else DARK_TONE
        poly = [(size / 2 + p[0] * escala, size / 2 - p[1] * escala) for p in pts]
        draw.polygon(poly, fill=tom, outline=OUTLINE)
    return img


def gerar(size: int, destino: Path) -> None:
    faces = outward_faces()
    base = final_pose(faces)
    folha = Image.new("RGBA", (size * FRAMES, size), (0, 0, 0, 0))
    eixo: Vec = (0.6, 0.8, 0.2)
    for i in range(FRAMES):
        t = i / (FRAMES - 1)
        ease = 1 - (1 - t) ** 3
        angulo = (1 - ease) * math.pi * 5
        quadro = render(matmul(axis_angle(eixo, angulo), base), faces, size)
        folha.paste(quadro, (i * size, 0))
    folha.save(destino)
    print(f"{destino} ({folha.width}x{folha.height}, {FRAMES} quadros)")


def main() -> None:
    pasta = Path(__file__).resolve().parent.parent / "public" / "sprites"
    gerar(SIZE, pasta / "d20.png")
    gerar(24, pasta / "d20p.png")


if __name__ == "__main__":
    main()
