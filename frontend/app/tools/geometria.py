"""Matemática 3D e paleta comuns aos scripts de sprite (dado, mão, chave): vetores, matrizes, icosaedro e cores.

Sem numpy: tuplas de três floats bastam para os poucos milhares de triângulos de um sprite.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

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


OUTLINE = cor(PALETA["contorno"])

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
