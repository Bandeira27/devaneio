"""Gera o sprite sheet do d20 low-poly (public/sprites/d20.png) sem Blender nem numpy.

Renderizador de software mínimo: icosaedro, sombreamento chapado em três tons, contorno de 1 pixel, 16 quadros
de uma rolagem que desacelera e termina com uma face virada para a câmera (a que recebe o número do motor).
Tudo em 48 x 48 por quadro; o navegador amplia sem suavizar (image-rendering: pixelated).

Uso: python3 gerar_dado.py
"""

from __future__ import annotations

import json
import math
from pathlib import Path

from PIL import Image, ImageDraw

SIZE = 48
FRAMES = 16
T = (1 + math.sqrt(5)) / 2
VERTS = [
    (-1, T, 0), (1, T, 0), (-1, -T, 0), (1, -T, 0),
    (0, -1, T), (0, 1, T), (0, -1, -T), (0, 1, -T),
    (T, 0, -1), (T, 0, 1), (-T, 0, -1), (-T, 0, 1),
]  # fmt: skip
FACES = [
    (0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11),
    (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
    (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9),
    (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1),
]  # fmt: skip

PALETA = json.loads((Path(__file__).resolve().parent / "sprites-paleta.json").read_text(encoding="utf-8"))


def cor(hexa: str) -> tuple[int, int, int]:
    """Converte `#rrggbb` da paleta única dos sprites (`sprites-paleta.json`) em tupla RGB."""
    return int(hexa[1:3], 16), int(hexa[3:5], 16), int(hexa[5:7], 16)


def tres_tons(material: str) -> tuple[tuple[int, int, int], tuple[int, int, int], tuple[int, int, int]]:
    """Os três tons (claro, médio, escuro) de um material da paleta."""
    claro, medio, escuro = PALETA[material]
    return cor(claro), cor(medio), cor(escuro)


LIGHT_TONE, MID_TONE, DARK_TONE = tres_tons("osso")
OUTLINE = cor(PALETA["contorno"])
LIGHT_DIR = (-0.25, 0.4, 0.88)

Vec = tuple[float, float, float]
Mat = tuple[Vec, Vec, Vec]


def norm(v: Vec) -> Vec:
    n = math.sqrt(sum(c * c for c in v))
    return (v[0] / n, v[1] / n, v[2] / n)


def dot(a: Vec, b: Vec) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def cross(a: Vec, b: Vec) -> Vec:
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def sub(a: Vec, b: Vec) -> Vec:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def apply(m: Mat, v: Vec) -> Vec:
    return (dot(m[0], v), dot(m[1], v), dot(m[2], v))


def matmul(a: Mat, b: Mat) -> Mat:
    cols = [(b[0][j], b[1][j], b[2][j]) for j in range(3)]
    def linha(i: int) -> Vec:
        return (dot(a[i], cols[0]), dot(a[i], cols[1]), dot(a[i], cols[2]))

    return (linha(0), linha(1), linha(2))


def axis_angle(axis: Vec, angle: float) -> Mat:
    x, y, z = norm(axis)
    c, s = math.cos(angle), math.sin(angle)
    k = 1 - c
    return (
        (c + x * x * k, x * y * k - z * s, x * z * k + y * s),
        (y * x * k + z * s, c + y * y * k, y * z * k - x * s),
        (z * x * k - y * s, z * y * k + x * s, c + z * z * k),
    )


def outward_faces() -> list[tuple[int, int, int]]:
    """Garante a ordem dos vértices com a normal para fora."""
    fixed = []
    for a, b, c in FACES:
        va, vb, vc = VERTS[a], VERTS[b], VERTS[c]
        n = cross(sub(vb, va), sub(vc, va))
        centro = ((va[0] + vb[0] + vc[0]) / 3, (va[1] + vb[1] + vc[1]) / 3, (va[2] + vb[2] + vc[2]) / 3)
        fixed.append((a, b, c) if dot(n, centro) > 0 else (a, c, b))
    return fixed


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
