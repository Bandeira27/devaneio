"""Gera as duas folhas do d20 low poly (public/sprites/) no renderizador da mão e da chave, sem Blender nem numpy.

- `d20.png`: 20 quadros do dado pousado, um por resultado; o número vem em algarismos de pixel 4 x 6 dentro da face
  da frente, na cor do contorno. A cena escolhe o quadro pela face; nada de texto por cima, que vazava do triângulo.
- `d20p.png`: 16 quadros do dado em voo, girando e crescendo de 16 a 48 pixels (cada quadro desenhado no próprio
  tamanho, para o pixel não engordar), até cair na pose do dado pousado.

As faces têm uma aresta de 1 pixel no tom escuro do osso, e a silhueta o contorno de sempre. 48 x 48 por quadro; o
navegador amplia sem suavizar (image-rendering: pixelated).

Uso: python3 gerar_dado.py
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image

from geometria import OUTLINE, T, VERTS, Mat, Vec, apply, axis_angle, cross, dot, matmul, norm, outward_faces, sub, tres_tons
from malha import IDENT, Malha, renderizar

SIZE = 48
FRAMES = 16
FACES = 20
OSSO = tres_tons("osso")
ARESTA = OSSO[2]
ENCHE = 0.47  # o raio do dado, em fração do lado do quadro

# Algarismos de 4 x 6 pixels: legíveis em 48 px e pequenos o bastante para dois caberem na face.
GLIFOS = {
    "0": (".##.", "#..#", "#..#", "#..#", "#..#", ".##."),
    "1": (".#..", "##..", ".#..", ".#..", ".#..", "###."),
    "2": (".##.", "#..#", "...#", "..#.", ".#..", "####"),
    "3": ("###.", "...#", ".##.", "...#", "...#", "###."),
    "4": ("#..#", "#..#", "#..#", "####", "...#", "...#"),
    "5": ("####", "#...", "###.", "...#", "...#", "###."),
    "6": (".##.", "#...", "###.", "#..#", "#..#", ".##."),
    "7": ("####", "...#", "..#.", "..#.", ".#..", ".#.."),
    "8": (".##.", "#..#", ".##.", "#..#", "#..#", ".##."),
    "9": (".##.", "#..#", "#..#", ".###", "...#", ".##."),
}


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


def dado(rot: Mat, raio_px: float) -> Image.Image:
    """Um quadro de SIZE pixels com o dado girado por `rot` e de raio `raio_px`."""
    malha = Malha()
    malha.d20((IDENT, (0.0, 0.0, 0.0)), 1.0, OSSO, por_face=True)
    return renderizar(malha, rot, SIZE, raio_px, arestas=ARESTA)


def tinta(n: int) -> list[tuple[int, int]]:
    """Os pixels do número `n`, com os algarismos lado a lado e 1 pixel entre eles."""
    return [
        (k * 5 + x, y)
        for k, algarismo in enumerate(str(n))
        for y, linha in enumerate(GLIFOS[algarismo])
        for x, c in enumerate(linha)
        if c == "#"
    ]


def dentro(px: float, py: float, tri: list[tuple[float, float]], folga: float) -> bool:
    """O ponto está dentro do triângulo, a pelo menos `folga` pixels de cada aresta."""
    distancias = []
    for (x1, y1), (x2, y2) in zip(tri, tri[1:] + tri[:1]):
        distancias.append(((x2 - x1) * (py - y1) - (y2 - y1) * (px - x1)) / math.hypot(x2 - x1, y2 - y1))
    return all(d >= folga for d in distancias) or all(d <= -folga for d in distancias)


def pousados(destino: Path) -> None:
    """A folha dos 20 resultados; falha se algum algarismo encostar na aresta da face."""
    faces = outward_faces()
    base = final_pose(faces)
    escala = SIZE * ENCHE
    k = 1 / math.sqrt(1 + T * T)
    tri = []
    for i in faces[0]:
        p = apply(base, (VERTS[i][0] * k, VERTS[i][1] * k, VERTS[i][2] * k))
        tri.append((SIZE / 2 + p[0] * escala, SIZE / 2 - p[1] * escala))
    gx, gy = sum(p[0] for p in tri) / 3, sum(p[1] for p in tri) / 3
    limpo = dado(base, escala)
    folha = Image.new("RGBA", (SIZE * FACES, SIZE), (0, 0, 0, 0))
    for n in range(1, FACES + 1):
        quadro = limpo.copy()
        pts = tinta(n)
        x0, x1 = min(x for x, _ in pts), max(x for x, _ in pts)
        ox, oy = round(gx - (x1 - x0 + 1) / 2) - x0, round(gy - 3)  # centra pela tinta: o "1" tem a coluna da direita vazia
        for x, y in pts:
            px, py = ox + x, oy + y
            cantos = ((px, py), (px + 1, py), (px, py + 1), (px + 1, py + 1))
            if not all(dentro(cx, cy, tri, 1.0) for cx, cy in cantos):
                raise SystemExit(f"o número {n} vaza da face em ({px}, {py})")
            quadro.putpixel((px, py), (*OUTLINE, 255))
        folha.paste(quadro, ((n - 1) * SIZE, 0))
    folha.save(destino, optimize=True)
    print(f"{destino} ({folha.width}x{folha.height}, {FACES} faces)")


def voo(destino: Path) -> None:
    """A folha do voo: gira em torno de um eixo fixo, desacelera e cresce até o tamanho do dado pousado."""
    base = final_pose(outward_faces())
    eixo: Vec = (0.6, 0.8, 0.2)
    folha = Image.new("RGBA", (SIZE * FRAMES, SIZE), (0, 0, 0, 0))
    for i in range(FRAMES):
        t = i / (FRAMES - 1)
        ease = 1 - (1 - t) ** 3
        lado = round(16 + (SIZE - 16) * ease)
        quadro = dado(matmul(axis_angle(eixo, (1 - ease) * math.pi * 5), base), lado * ENCHE)
        folha.paste(quadro, (i * SIZE, 0))
    folha.save(destino, optimize=True)
    print(f"{destino} ({folha.width}x{folha.height}, {FRAMES} quadros)")


def main() -> None:
    pasta = Path(__file__).resolve().parent.parent / "public" / "sprites"
    pousados(pasta / "d20.png")
    voo(pasta / "d20p.png")


if __name__ == "__main__":
    main()
