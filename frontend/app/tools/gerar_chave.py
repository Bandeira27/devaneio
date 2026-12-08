"""Gera a chave low-poly do carregamento de tela (public/sprites/chave.png) sem Blender nem numpy.

Renderizador de software mínimo: a chave é montada com caixas, prismas e um toro de baixa resolução, em sombreamento
chapado de três tons do bronze, com z-buffer e contorno de 1 pixel só na silhueta. A folha tem 8 quadros de uma volta
inteira sobre o próprio eixo, com a chave inclinada na tela: de perfil ela continua uma diagonal legível. O quadro 0 é a
chave de frente e serve de quadro parado com movimento reduzido. Tudo em 64 x 64 por quadro; o navegador amplia sem
suavizar (image-rendering: pixelated).

Uso: python3 gerar_chave.py
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image

from gerar_dado import OUTLINE, Mat, Vec, apply, axis_angle, cross, dot, matmul, norm, sub, tres_tons

SIZE = 64
FRAMES = 8
SCALE = 21
PIVOT: Vec = (0.0, 0.2, 0.0)
PITCH = 0.35
LEAN = 0.55
LIGHT: Vec = norm((-0.45, 0.75, 0.65))
BRONZE = tres_tons("bronze")

Tri = tuple[Vec, Vec, Vec]
Color = tuple[int, int, int]


def orient(tri: Tri, centro: Vec) -> Tri:
    """Põe os vértices na ordem em que a normal aponta para fora do sólido que tem esse centro."""
    a, b, c = tri
    n = cross(sub(b, a), sub(c, a))
    meio = ((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3)
    return tri if dot(n, sub(meio, centro)) >= 0 else (a, c, b)


def box(cx: float, cy: float, cz: float, sx: float, sy: float, sz: float) -> list[Tri]:
    """Caixa de 12 triângulos centrada em (cx, cy, cz)."""
    cantos = [
        (cx + (sx / 2 if i & 1 else -sx / 2), cy + (sy / 2 if i & 2 else -sy / 2), cz + (sz / 2 if i & 4 else -sz / 2))
        for i in range(8)
    ]
    faces = [(0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (1, 3, 7, 5)]
    out: list[Tri] = []
    for a, b, c, d in faces:
        out.append(orient((cantos[a], cantos[b], cantos[c]), (cx, cy, cz)))
        out.append(orient((cantos[a], cantos[c], cantos[d]), (cx, cy, cz)))
    return out


def prism(lados: int, raio: float, y0: float, y1: float) -> list[Tri]:
    """Prisma reto de `lados` faces, de y0 a y1, sobre o eixo Y."""
    base = [(raio * math.cos(math.tau * i / lados), y0, raio * math.sin(math.tau * i / lados)) for i in range(lados)]
    topo = [(x, y1, z) for x, _, z in base]
    centro = (0.0, (y0 + y1) / 2, 0.0)
    out: list[Tri] = []
    for i in range(lados):
        j = (i + 1) % lados
        out.append(orient((base[i], base[j], topo[j]), centro))
        out.append(orient((base[i], topo[j], topo[i]), centro))
    for i in range(1, lados - 1):
        out.append(orient((base[0], base[i], base[i + 1]), centro))
        out.append(orient((topo[0], topo[i], topo[i + 1]), centro))
    return out


def argola(raio: float, secao: float, cy: float, voltas: int = 8, lados: int = 4) -> list[Tri]:
    """Toro deitado no plano XY (a argola da chave), de baixa resolução."""

    def ponto(i: int, j: int) -> Vec:
        th = math.tau * i / voltas
        ph = math.tau * j / lados + math.pi / 4
        rr = raio + secao * math.cos(ph)
        return (rr * math.cos(th), cy + rr * math.sin(th), secao * math.sin(ph))

    out: list[Tri] = []
    for i in range(voltas):
        tubo = (raio * math.cos(math.tau * (i + 0.5) / voltas), cy + raio * math.sin(math.tau * (i + 0.5) / voltas), 0.0)
        for j in range(lados):
            a, b, c, d = ponto(i, j), ponto(i + 1, j), ponto(i + 1, j + 1), ponto(i, j + 1)
            out.append(orient((a, b, c), tubo))
            out.append(orient((a, c, d), tubo))
    return out


def chave() -> list[Tri]:
    """A chave inteira: argola, haste, colar e dois dentes."""
    return [
        *argola(0.42, 0.14, 0.98),
        *prism(6, 0.115, -1.12, 0.56),
        *prism(6, 0.21, 0.42, 0.58),
        *box(0.2, -0.95, 0, 0.32, 0.2, 0.15),
        *box(0.17, -0.62, 0, 0.26, 0.17, 0.15),
    ]


def tom(luz: float) -> Color:
    """Os três tons do bronze: claro, médio e escuro, conforme a luz que a face recebe."""
    claro, medio, escuro = BRONZE
    return claro if luz > 0.5 else medio if luz > 0.2 else escuro


def render(tris: list[Tri], yaw: float) -> Image.Image:
    """Um quadro: a chave virada `yaw` radianos, com z-buffer, sombreamento chapado e contorno de silhueta."""
    rot: Mat = matmul(
        axis_angle((0, 0, 1), LEAN),
        matmul(axis_angle((1, 0, 0), PITCH), axis_angle((0, 1, 0), yaw)),
    )
    cor: list[Color | None] = [None] * (SIZE * SIZE)
    fundo = -1e9
    zbuf = [fundo] * (SIZE * SIZE)
    cx, cy = SIZE / 2, SIZE / 2 + 1
    for tri in tris:
        a, b, c = (apply(rot, sub(p, PIVOT)) for p in tri)
        n = norm(cross(sub(b, a), sub(c, a)))
        if n[2] <= 0.001:
            continue
        cinza = tom(max(0.0, min(1.0, dot(n, LIGHT))))
        ax, ay = cx + a[0] * SCALE, cy - a[1] * SCALE
        bx, by = cx + b[0] * SCALE, cy - b[1] * SCALE
        qx, qy = cx + c[0] * SCALE, cy - c[1] * SCALE
        area = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax)
        if abs(area) < 1e-6:
            continue
        for y in range(max(0, math.floor(min(ay, by, qy))), min(SIZE - 1, math.ceil(max(ay, by, qy))) + 1):
            for x in range(max(0, math.floor(min(ax, bx, qx))), min(SIZE - 1, math.ceil(max(ax, bx, qx))) + 1):
                px, py = x + 0.5, y + 0.5
                w0 = ((bx - px) * (qy - py) - (by - py) * (qx - px)) / area
                w1 = ((qx - px) * (ay - py) - (qy - py) * (ax - px)) / area
                w2 = 1 - w0 - w1
                if w0 < -1e-6 or w1 < -1e-6 or w2 < -1e-6:
                    continue
                z = w0 * a[2] + w1 * b[2] + w2 * c[2]
                i = y * SIZE + x
                if z > zbuf[i]:
                    zbuf[i] = z
                    cor[i] = cinza
    img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    for y in range(SIZE):
        for x in range(SIZE):
            pintado = cor[y * SIZE + x]
            if pintado is not None:
                img.putpixel((x, y), (*pintado, 255))
            elif any(
                0 <= x + dx < SIZE and 0 <= y + dy < SIZE and cor[(y + dy) * SIZE + x + dx] is not None
                for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1))
            ):
                img.putpixel((x, y), (*OUTLINE, 255))
    return img


def main() -> None:
    tris = chave()
    folha = Image.new("RGBA", (SIZE * FRAMES, SIZE), (0, 0, 0, 0))
    for i in range(FRAMES):
        folha.paste(render(tris, math.tau * i / FRAMES), (i * SIZE, 0))
    destino = Path(__file__).resolve().parent.parent / "public" / "sprites" / "chave.png"
    folha.save(destino, optimize=True)
    print(f"{destino} ({folha.width}x{folha.height}, {FRAMES} quadros)")


if __name__ == "__main__":
    main()
