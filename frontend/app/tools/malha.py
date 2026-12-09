"""Malha low poly e renderizador de software dos sprites do dado e da mão: z-buffer, três tons e contorno de silhueta.

A malha é uma lista de triângulos, cada um com o seu material (três tons da paleta) e o id da peça a que pertence. O
renderizador projeta em ortográfica, pinta o pixel mais próximo da câmera com o tom que a luz de cima e da esquerda
lhe dá e contorna só a silhueta, em 1 pixel, como na chave (`gerar_chave.py`). Pixel chapado: alfa 0 ou 255.
"""

from __future__ import annotations

import math

from PIL import Image

from geometria import OUTLINE, VERTS, Mat, Vec, apply, cross, dot, matmul, norm, outward_faces, sub

Color = tuple[int, int, int]
Tons = tuple[Color, Color, Color]
Tri = tuple[Vec, Vec, Vec]
Xf = tuple[Mat, Vec]  # rotação e translação de uma peça
IDENT: Mat = ((1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0))
LUZ = norm((-0.4, 0.55, 0.75))


def compor(pai: Xf, rot: Mat, t: Vec) -> Xf:
    """A transformação de uma peça filha: gira `rot` e anda `t` no espaço do pai."""
    m, p = pai
    q = apply(m, t)
    return (matmul(m, rot), (p[0] + q[0], p[1] + q[1], p[2] + q[2]))


def ponto(xf: Xf, v: Vec) -> Vec:
    """Um ponto do espaço da peça levado ao mundo."""
    q = apply(xf[0], v)
    return (q[0] + xf[1][0], q[1] + xf[1][1], q[2] + xf[1][2])


def orientar(tri: Tri, centro: Vec) -> Tri:
    """Põe os vértices na ordem em que a normal aponta para fora do sólido que tem esse centro."""
    a, b, c = tri
    n = cross(sub(b, a), sub(c, a))
    meio = ((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3)
    return tri if dot(n, sub(meio, centro)) >= 0 else (a, c, b)


def _icosfera(nivel: int) -> tuple[list[Vec], list[tuple[int, int, int]]]:
    """Icosaedro unitário subdividido `nivel` vezes (cada triângulo vira quatro, projetados na esfera)."""
    vs = [norm((float(x), float(y), float(z))) for x, y, z in VERTS]
    fs = outward_faces()
    for _ in range(nivel):
        meios: dict[tuple[int, int], int] = {}

        def meio(i: int, j: int) -> int:
            chave = (min(i, j), max(i, j))
            if chave not in meios:
                vs.append(norm(_meio(vs[i], vs[j], 0.5)))
                meios[chave] = len(vs) - 1
            return meios[chave]

        novas = []
        for a, b, c in fs:
            ab, bc, ca = meio(a, b), meio(b, c), meio(c, a)
            novas += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        fs = novas
    return vs, fs


class Malha:
    """Triângulos com material e peça; cada método acrescenta um sólido e lhe dá um id próprio."""

    def __init__(self) -> None:
        self.tris: list[tuple[Tri, Tons, int]] = []
        self._pecas = 0

    def nova_peca(self) -> int:
        self._pecas += 1
        return self._pecas

    def caixa(self, xf: Xf, centro: Vec, tamanho: Vec, tons: Tons, por_face: bool = False) -> None:
        """Caixa alinhada aos eixos da peça (a unha); com `por_face`, cada face é uma peça (para as arestas do d6)."""
        pid = self.nova_peca()
        cx, cy, cz = centro
        sx, sy, sz = (t / 2 for t in tamanho)
        cantos = [ponto(xf, (cx + (sx if i & 1 else -sx), cy + (sy if i & 2 else -sy), cz + (sz if i & 4 else -sz))) for i in range(8)]
        meio = ponto(xf, centro)
        for a, b, c, d in ((0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (1, 3, 7, 5)):
            if por_face:
                pid = self.nova_peca()
            self.tris.append((orientar((cantos[a], cantos[b], cantos[c]), meio), tons, pid))
            self.tris.append((orientar((cantos[a], cantos[c], cantos[d]), meio), tons, pid))

    def elipsoide(self, xf: Xf, centro: Vec, raios: Vec, tons: Tons, nivel: int = 0) -> None:
        """Elipsoide de baixa resolução (icosaedro, ou subdividido uma vez com `nivel=1`): nós, pontas, músculos."""
        pid = self.nova_peca()
        vs, fs = _icosfera(nivel)
        meio = ponto(xf, centro)
        for a, b, c in fs:
            pa, pb, pc = (ponto(xf, (centro[0] + vs[i][0] * raios[0], centro[1] + vs[i][1] * raios[1], centro[2] + vs[i][2] * raios[2])) for i in (a, b, c))
            self.tris.append((orientar((pa, pb, pc), meio), tons, pid))

    def secoes(self, xf: Xf, secoes: list[tuple[float, float, float, float, float]], tons: Tons, tampa: bool = True) -> None:
        """Sólido por seções ao longo do z da peça: cada seção é (z, cx, cy, meia-largura, meia-altura), de canto arredondado.

        É assim que a palma, as falanges e a manga ganham forma de mão e não de caixa.
        """
        pid = self.nova_peca()
        lados = 8
        aneis = [_secao(xf, *s, lados) for s in secoes]
        centros = [ponto(xf, (s[1], s[2], s[0])) for s in secoes]
        for k in range(len(secoes) - 1):
            a, b = aneis[k], aneis[k + 1]
            meio = _meio(centros[k], centros[k + 1], 0.5)
            for i in range(lados):
                j = (i + 1) % lados
                self.tris.append((orientar((a[i], a[j], b[j]), meio), tons, pid))
                self.tris.append((orientar((a[i], b[j], b[i]), meio), tons, pid))
        if tampa:
            for k, vizinho in ((0, 1), (len(secoes) - 1, len(secoes) - 2)):
                anel = aneis[k]
                dentro = _meio(centros[k], centros[vizinho], 0.1)
                for i in range(1, lados - 1):
                    self.tris.append((orientar((anel[0], anel[i], anel[i + 1]), dentro), tons, pid))

    def d20(self, xf: Xf, raio: float, tons: Tons, por_face: bool = False) -> None:
        """Icosaedro de raio `raio` no centro da peça; com `por_face`, cada face é uma peça (para as arestas)."""
        pid = self.nova_peca()
        k = raio / math.sqrt(1 + ((1 + math.sqrt(5)) / 2) ** 2)
        meio = ponto(xf, (0.0, 0.0, 0.0))
        for a, b, c in outward_faces():
            if por_face:
                pid = self.nova_peca()
            pa, pb, pc = (ponto(xf, (VERTS[i][0] * k, VERTS[i][1] * k, VERTS[i][2] * k)) for i in (a, b, c))
            self.tris.append((orientar((pa, pb, pc), meio), tons, pid))


def _meio(a: Vec, b: Vec, u: float) -> Vec:
    """O ponto a uma fração `u` do caminho de `a` até `b`."""
    return (a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u)


def _secao(xf: Xf, z: float, cx: float, cy: float, hw: float, hh: float, lados: int) -> list[Vec]:
    """Anel de `lados` vértices numa superelipse (retângulo de canto arredondado) no plano z da peça."""
    pts = []
    for i in range(lados):
        th = math.tau * (i + 0.5) / lados
        c, s = math.cos(th), math.sin(th)
        x = hw * math.copysign(abs(c) ** (2 / 2.4), c)
        y = hh * math.copysign(abs(s) ** (2 / 2.4), s)
        pts.append(ponto(xf, (cx + x, cy + y, z)))
    return pts


def renderizar(malha: Malha, rot: Mat, lado: int, escala: float, deslocar: tuple[float, float] = (0, 0), arestas: Color | None = None) -> Image.Image:
    """Um quadro de `lado` pixels: a malha girada por `rot`, com z-buffer, três tons e contorno de silhueta.

    `escala` é quantos pixels vale uma unidade do mundo; `deslocar` move o enquadramento. Com `arestas`, a divisa entre
    peças vizinhas ganha essa cor (as faces do dado).
    """
    cor: list[Color | None] = [None] * (lado * lado)
    peca = [0] * (lado * lado)
    zbuf = [-1e9] * (lado * lado)
    cx, cy = lado / 2 + deslocar[0], lado / 2 + deslocar[1]
    for tri, tons, pid in malha.tris:
        a, b, c = (apply(rot, p) for p in tri)
        n = norm(cross(sub(b, a), sub(c, a)))
        if n[2] <= 0.001:
            continue
        luz = max(0.0, min(1.0, dot(n, LUZ)))
        tom = tons[0] if luz > 0.55 else tons[1] if luz > 0.25 else tons[2]
        ax, ay = cx + a[0] * escala, cy - a[1] * escala
        bx, by = cx + b[0] * escala, cy - b[1] * escala
        qx, qy = cx + c[0] * escala, cy - c[1] * escala
        area = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax)
        if abs(area) < 1e-6:
            continue
        for y in range(max(0, math.floor(min(ay, by, qy))), min(lado - 1, math.ceil(max(ay, by, qy))) + 1):
            for x in range(max(0, math.floor(min(ax, bx, qx))), min(lado - 1, math.ceil(max(ax, bx, qx))) + 1):
                px, py = x + 0.5, y + 0.5
                w0 = ((bx - px) * (qy - py) - (by - py) * (qx - px)) / area
                w1 = ((qx - px) * (ay - py) - (qy - py) * (ax - px)) / area
                w2 = 1 - w0 - w1
                if w0 < -1e-6 or w1 < -1e-6 or w2 < -1e-6:
                    continue
                z = w0 * a[2] + w1 * b[2] + w2 * c[2]
                i = y * lado + x
                if z > zbuf[i]:
                    zbuf[i], cor[i], peca[i] = z, tom, pid
    img = Image.new("RGBA", (lado, lado), (0, 0, 0, 0))
    for y in range(lado):
        for x in range(lado):
            i = y * lado + x
            pintado = cor[i]
            if pintado is not None:
                if arestas is not None and _divisa(cor, peca, lado, x, y):
                    pintado = arestas
                img.putpixel((x, y), (*pintado, 255))
            elif any(
                0 <= x + dx < lado and 0 <= y + dy < lado and cor[(y + dy) * lado + x + dx] is not None
                for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1))
            ):
                img.putpixel((x, y), (*OUTLINE, 255))
    return img


def _divisa(cor: list[Color | None], peca: list[int], lado: int, x: int, y: int) -> bool:
    """O pixel encosta, à direita ou embaixo, num pixel pintado de outra peça (a linha de 1 pixel entre faces)."""
    i = y * lado + x
    for dx, dy in ((1, 0), (0, 1)):
        xx, yy = x + dx, y + dy
        if xx < lado and yy < lado:
            j = yy * lado + xx
            if cor[j] is not None and peca[j] != peca[i]:
                return True
    return False
