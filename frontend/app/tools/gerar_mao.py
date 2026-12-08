"""Gera a mão lançando o dado (public/sprites/mao.png + public/sprites/mao.json), no renderizador da chave, sem Blender.

A mão (`mao_modelo.py`) vem com a palma para baixo, segurando o dado como uma bola por cima: os dedos descem pela frente
e o envolvem, o polegar fecha por trás (`mao_pegada.py`). Chacoalha duas vezes, recua armando o pulso, avança, solta com
um estalo do pulso e os dedos se abrem; depois relaxa. O movimento passa pelas poses sem parar em nenhuma (Hermite com
tangentes de Catmull-Rom). A câmera olha de lado, em 3/4. No quadro de soltura o dado some do sprite e o CSS assume o
voo: `mao.json` guarda o quadro e onde, no sprite, o dado estava no quadro anterior.

Uso: python3 gerar_mao.py
"""

from __future__ import annotations

import json
import math
from pathlib import Path

from PIL import Image

from geometria import apply, axis_angle, matmul, norm, tres_tons
from malha import Malha, Xf, ponto, renderizar
from mao_modelo import DEDOS, Angulos, mao, rx, ry
from mao_pegada import dedos, polegar_angulos

SIZE = 128
FRAMES = 24
SOLTURA = 13  # o primeiro quadro sem o dado: 13/23 do tempo
ESCALA = 38  # pixels por unidade do mundo
CAMERA = matmul(rx(-0.55), ry(1.05))
ENQUADRA = (-13, 14)  # a mão fica no canto de baixo e à esquerda, sem cortar nenhum quadro
DADO = (0.0, -0.33, 0.30)  # o centro do dado no espaço da mão, sob a palma
RAIO = 0.21
OSSO = tres_tons("osso")
JUNTAS = (0.90, 1.30, 0.80)  # quanto cada junta (base, meio, ponta) dobra da curva da mão aberta
SACODE = norm((0.4, 1.0, 0.3))  # o eixo em que o dado balança dentro da mão ao chacoalhar

PEGA = dedos(DADO, RAIO)
POLEGAR = polegar_angulos(DADO, RAIO)
SEGURA = (1.0, *POLEGAR)  # curva, flexão e adução do polegar; enquanto o peso da pegada é 1, os dedos vêm só da pegada
ABRE = (-0.06, 0.02, 0.10)  # logo após soltar: dedos esticados, um pouco além do reto (o estalo)
RELAXA = (0.16, 0.12, 0.25)

# (tempo, x, y, z, inclinação do pulso, curva, flexão do polegar, adução do polegar)
POSES = [
    (0.00, -0.05, -0.04, -0.80, 0.00, *SEGURA),
    (0.07, -0.05, 0.05, -0.86, -0.14, *SEGURA),  # chacoalha
    (0.14, -0.05, -0.07, -0.92, 0.10, *SEGURA),
    (0.30, -0.05, 0.12, -1.30, -0.62, *SEGURA),  # recua, o pulso armado
    (0.48, 0.00, 0.22, -0.40, -0.28, *SEGURA),  # avança
    (0.58, 0.00, 0.22, 0.02, 0.26, 0.30, 0.15, 0.35),  # solta: o pulso estala e os dedos se abrem
    (0.68, 0.00, 0.16, 0.16, 0.44, *ABRE),
    (0.84, 0.00, 0.06, 0.12, 0.30, *RELAXA),
    (1.00, 0.00, 0.00, 0.06, 0.20, *RELAXA),
]


def pose(t: float) -> list[float]:
    """Os valores da pose no tempo `t`: Hermite com tangentes de Catmull-Rom, parada só nas pontas."""
    n = len(POSES)
    for i in range(n - 1):
        t0, t1 = POSES[i][0], POSES[i + 1][0]
        if t0 <= t <= t1:
            h = t1 - t0
            u = (t - t0) / h
            saida = []
            for c in range(1, len(POSES[0])):

                def tangente(j: int) -> float:
                    if j in (0, n - 1):
                        return 0.0
                    return (POSES[j + 1][c] - POSES[j - 1][c]) / (POSES[j + 1][0] - POSES[j - 1][0])

                m0, m1 = tangente(i) * h, tangente(i + 1) * h
                u2, u3 = u * u, u * u * u
                p0, p1 = POSES[i][c], POSES[i + 1][c]
                saida.append((2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * m1)
            return saida
    return list(POSES[-1][1:])


def peso_pegada(t: float) -> float:
    """1 enquanto segura; cai a 0 entre logo depois do avanço (pose em 0,48) e a soltura, abrindo os dedos para a curva."""
    t0, t1 = 0.50, SOLTURA / (FRAMES - 1)
    return 1.0 if t <= t0 else 0.0 if t >= t1 else 1 - (t - t0) / (t1 - t0)


def angulos(curva: float, peso: float) -> list[Angulos]:
    """Os ângulos de cada dedo: a pegada, misturada pelo `peso` com a curva da mão que se abre."""
    saida = []
    for (_, _, _, _, _, cascata), pega in zip(DEDOS, PEGA):
        c = curva * cascata + 0.10 * cascata
        aberta = (c * JUNTAS[0], c * JUNTAS[1], c * JUNTAS[2])
        a1, a2, a3 = (peso * p + (1 - peso) * q for p, q in zip(pega, aberta))
        saida.append((a1, a2, a3))
    return saida


def quadro(f: int) -> tuple[Image.Image, tuple[float, float]]:
    """O quadro `f` e onde o centro do dado cai nele, em pixels do sprite."""
    t = f / (FRAMES - 1)
    x, y, z, inclina, curva, flexao, aducao = pose(t)
    curva = max(-0.08, curva)
    peso = peso_pegada(t)
    m = Malha()
    raiz: Xf = (rx(inclina), (x, y, z))
    mao(m, raiz, angulos(curva, peso), flexao, aducao, abertura=max(0.0, 0.8 - curva) * (1 - peso))
    centro = ponto(raiz, DADO)
    if f < SOLTURA:
        sacode = 0.55 * math.sin(t * math.tau * 3.5) * max(0.0, 1 - t / 0.32)  # dois balanços que morrem antes do recuo
        m.d20((matmul(raiz[0], axis_angle(SACODE, sacode)), centro), RAIO, OSSO)
    c = apply(CAMERA, centro)
    onde = (SIZE / 2 + ENQUADRA[0] + c[0] * ESCALA, SIZE / 2 + ENQUADRA[1] - c[1] * ESCALA)
    return renderizar(m, CAMERA, SIZE, ESCALA, ENQUADRA), onde


def main() -> None:
    folha = Image.new("RGBA", (SIZE * FRAMES, SIZE), (0, 0, 0, 0))
    solta = (0.0, 0.0)
    for f in range(FRAMES):
        img, onde = quadro(f)
        folha.paste(img, (f * SIZE, 0))
        if f == SOLTURA - 1:
            solta = onde
    pasta = Path(__file__).resolve().parent.parent / "public" / "sprites"
    folha.save(pasta / "mao.png", optimize=True)
    meta = {"size": SIZE, "frames": FRAMES, "release": {"frame": SOLTURA, "x": round(solta[0]), "y": round(solta[1])}}
    # no formato do Prettier, que confere o JSON versionado
    (pasta / "mao.json").write_text(json.dumps(meta).replace("{", "{ ").replace("}", " }") + "\n", encoding="utf-8")
    print(meta, f"soltura em {solta[0]:.2f}, {solta[1]:.2f}")


if __name__ == "__main__":
    main()
