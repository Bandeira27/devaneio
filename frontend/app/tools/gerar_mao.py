"""Gera a mão 3D low-poly lançando o dado (public/sprites/mao.png + public/sprites/mao.json), sem Blender.

Estilo de 2002: caixas e prismas, sombreamento chapado em três tons, contorno de 1 pixel. A câmera olha de cima e
de trás, como na primeira pessoa de um RPG antigo. A mão sobe com o dado na palma, balança para a frente e abre os
dedos; no quadro de soltura o dado some do sprite e o CSS assume o voo (mao.json guarda onde ele estava).

Uso: python3 gerar_mao.py
"""

from __future__ import annotations

import json
import math
from pathlib import Path

from PIL import Image, ImageDraw

from gerar_dado import LIGHT_TONE, MID_TONE, DARK_TONE, OUTLINE, VERTS, Vec, apply, axis_angle, cross, dot, norm, outward_faces, sub

SIZE = 128
FRAMES = 24
SCALE = 46
PITCH = math.radians(35)
FWD: Vec = (0.0, -math.sin(PITCH), math.cos(PITCH))
UP: Vec = (0.0, math.cos(PITCH), math.sin(PITCH))
LIGHT: Vec = norm((-0.35, 0.85, -0.4))
CENTRO = (SIZE / 2 + 12, SIZE / 2 - 4)

Tone = tuple[tuple[int, int, int], tuple[int, int, int], tuple[int, int, int]]
SKIN: Tone = ((222, 172, 126), (188, 138, 98), (140, 98, 72))
SLEEVE: Tone = ((170, 84, 60), (130, 62, 46), (88, 42, 32))
BRONZE: Tone = ((217, 191, 132), (184, 151, 90), (122, 98, 56))
BONE: Tone = (LIGHT_TONE, MID_TONE, DARK_TONE)

Xf = tuple[tuple[Vec, Vec, Vec], Vec]  # rotação, translação
Poly = tuple[float, list[tuple[float, float]], Tone, Vec]

CUBE_FACES = [
    [(1, -1, -1), (1, 1, -1), (1, 1, 1), (1, -1, 1)],
    [(-1, -1, 1), (-1, 1, 1), (-1, 1, -1), (-1, -1, -1)],
    [(-1, 1, -1), (-1, 1, 1), (1, 1, 1), (1, 1, -1)],
    [(-1, -1, 1), (-1, -1, -1), (1, -1, -1), (1, -1, 1)],
    [(-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)],
    [(1, -1, -1), (-1, -1, -1), (-1, 1, -1), (1, 1, -1)],
]  # fmt: skip


def mat_mul(a: tuple[Vec, Vec, Vec], b: tuple[Vec, Vec, Vec]) -> tuple[Vec, Vec, Vec]:
    cols = [(b[0][j], b[1][j], b[2][j]) for j in range(3)]

    def linha(i: int) -> Vec:
        return (dot(a[i], cols[0]), dot(a[i], cols[1]), dot(a[i], cols[2]))

    return (linha(0), linha(1), linha(2))


def compose(pai: Xf, rot: tuple[Vec, Vec, Vec], t: Vec) -> Xf:
    mover = apply(pai[0], t)
    return (mat_mul(pai[0], rot), (mover[0] + pai[1][0], mover[1] + pai[1][1], mover[2] + pai[1][2]))


def rot_x(a: float) -> tuple[Vec, Vec, Vec]:
    return axis_angle((1, 0, 0), a)


def rot_y(a: float) -> tuple[Vec, Vec, Vec]:
    return axis_angle((0, 1, 0), a)


def rot_z(a: float) -> tuple[Vec, Vec, Vec]:
    return axis_angle((0, 0, 1), a)


def to_screen(p: Vec) -> tuple[float, float]:
    return (CENTRO[0] + p[0] * SCALE, CENTRO[1] - dot(p, UP) * SCALE)


def box(polys: list[Poly], xf: Xf, centro: Vec, meio: Vec, tone: Tone) -> None:
    for face in CUBE_FACES:
        mundo = []
        for sx, sy, sz in face:
            local = (centro[0] + sx * meio[0], centro[1] + sy * meio[1], centro[2] + sz * meio[2])
            q = apply(xf[0], local)
            mundo.append((q[0] + xf[1][0], q[1] + xf[1][1], q[2] + xf[1][2]))
        n = norm(cross(sub(mundo[1], mundo[0]), sub(mundo[2], mundo[0])))
        if dot(n, FWD) >= 0:
            continue
        prof = sum(dot(p, FWD) for p in mundo) / 4
        polys.append((prof, [to_screen(p) for p in mundo], tone, n))


def d20(polys: list[Poly], xf: Xf, centro: Vec, raio: float) -> None:
    k = raio / math.sqrt(1 + ((1 + math.sqrt(5)) / 2) ** 2)
    c0 = apply(xf[0], centro)
    mundo0 = (c0[0] + xf[1][0], c0[1] + xf[1][1], c0[2] + xf[1][2])
    for a, b, c in outward_faces():
        pts = []
        for i in (a, b, c):
            q = apply(xf[0], (VERTS[i][0] * k, VERTS[i][1] * k, VERTS[i][2] * k))
            pts.append((q[0] + mundo0[0], q[1] + mundo0[1], q[2] + mundo0[2]))
        n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])))
        if dot(n, FWD) >= 0:
            continue
        prof = sum(dot(p, FWD) for p in pts) / 3 - 0.001
        polys.append((prof, [to_screen(p) for p in pts], BONE, n))


def smooth(t: float) -> float:
    return t * t * (3 - 2 * t)


# (instante, x, y, z, inclinação, fechamento dos dedos)
KEYS = [
    (0.00, 0.0, -0.20, -0.9, -0.17, 0.80),
    (0.30, 0.0, 0.10, -1.1, -0.61, 0.80),
    (0.55, 0.0, 0.20, 0.1, 0.00, 0.78),
    (0.70, 0.0, 0.15, 0.5, 0.26, 0.05),
    (1.00, 0.0, 0.00, 0.4, 0.17, 0.00),
]  # fmt: skip
RELEASE = round(0.60 * (FRAMES - 1))
YAW = 0.5  # a mão vem de baixo à esquerda e aponta para cima à direita (a bandeja)


def pose(t: float) -> tuple[Vec, float, float]:
    for (t0, *a), (t1, *b) in zip(KEYS, KEYS[1:]):
        if t0 <= t <= t1:
            u = smooth((t - t0) / (t1 - t0))
            v = [x + (y - x) * u for x, y in zip(a, b)]
            return (v[0], v[1], v[2]), v[3], v[4]
    last = KEYS[-1]
    return (last[1], last[2], last[3]), last[4], last[5]


def build(frame: int) -> tuple[list[Poly], tuple[float, float]]:
    t = frame / (FRAMES - 1)
    pos, pitch, curl = pose(t)
    # mão com a palma para baixo: só a inclinação do pulso; o dado fica escondido sob os dedos fechados
    giro = rot_y(YAW)
    pos = apply(giro, pos)
    raiz: Xf = (mat_mul(giro, rot_x(pitch)), pos)
    polys: list[Poly] = []
    box(polys, raiz, (0, 0, 0), (0.45, 0.11, 0.45), SKIN)  # palma
    box(polys, raiz, (0, 0, -1.05), (0.31, 0.22, 0.55), SLEEVE)  # antebraço
    box(polys, raiz, (0, 0, -0.52), (0.35, 0.26, 0.07), BRONZE)  # punho de bronze
    for x, fator in zip((-0.34, -0.115, 0.115, 0.34), (0.95, 1.05, 1.0, 0.8)):
        a1, a2 = 0.30 * fator, 0.24 * fator
        base = compose(raiz, rot_x(0), (x, 0, 0.45))
        s1 = compose(base, rot_x(curl * 1.15), (0, 0, 0))
        box(polys, s1, (0, 0, a1 / 2), (0.1, 0.085, a1 / 2), SKIN)
        s2 = compose(s1, rot_x(curl * 1.35), (0, 0, a1))
        box(polys, s2, (0, 0, a2 / 2), (0.092, 0.08, a2 / 2), SKIN)
    base_t = compose(raiz, rot_y(-0.6), (-0.45, 0, -0.05))
    t1 = compose(base_t, rot_x(curl * 0.9), (0, 0, 0))
    box(polys, t1, (0, 0, 0.14), (0.11, 0.095, 0.14), SKIN)
    t2 = compose(t1, rot_x(curl * 0.9), (0, 0, 0.28))
    box(polys, t2, (0, 0, 0.11), (0.1, 0.085, 0.11), SKIN)
    centro_dado: Vec = (0.0, -0.30, 0.38)
    mundo = apply(raiz[0], centro_dado)
    mundo = (mundo[0] + pos[0], mundo[1] + pos[1], mundo[2] + pos[2])
    return polys, to_screen(mundo)


def render(polys: list[Poly]) -> Image.Image:
    img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    for _, pts, tone, n in sorted(polys, key=lambda p: -p[0]):
        luz = dot(n, LIGHT)
        cor = tone[0] if luz > 0.55 else tone[1] if luz > 0.15 else tone[2]
        draw.polygon(pts, fill=cor, outline=OUTLINE)
    return img


def main() -> None:
    folha = Image.new("RGBA", (SIZE * FRAMES, SIZE), (0, 0, 0, 0))
    solta = (0.0, 0.0)
    for f in range(FRAMES):
        polys, centro_dado = build(f)
        folha.paste(render(polys), (f * SIZE, 0))
        if f == RELEASE:
            solta = centro_dado
    pasta = Path(__file__).resolve().parent.parent / "public" / "sprites"
    folha.save(pasta / "mao.png")
    meta = {"size": SIZE, "frames": FRAMES, "release": {"frame": RELEASE, "x": round(solta[0]), "y": round(solta[1])}}
    (pasta / "mao.json").write_text(json.dumps(meta))
    print(meta)


if __name__ == "__main__":
    main()
