"""Junta as rodadas numa nota: regras (código), qualidade (juiz) e latência, no geral e por tag."""

from __future__ import annotations

import statistics
from collections import defaultdict
from typing import Any


def _p(valores: list[float], q: float) -> float | None:
    if not valores:
        return None
    ordenados = sorted(valores)
    return ordenados[min(len(ordenados) - 1, round(q * (len(ordenados) - 1)))]


def _bloco(rodadas: list[dict[str, Any]]) -> dict[str, Any]:
    # Uma rodada só conta se passou em TODAS as regras: a média por checagem esconde a falha que quebra o jogo.
    limpas = [all(ok for _, ok, _ in r["verificacoes"]) for r in rodadas]
    notas = [n for r in rodadas for n in r.get("juiz", {}).get("notas", {}).values()]
    por_acao = [sum(r["latencias"]) for r in rodadas if r["latencias"]]
    regras = 100 * sum(limpas) / len(limpas) if limpas else None
    qualidade = 100 * (statistics.mean(notas) - 1) / 4 if notas else None
    partes = [v for v in (regras, qualidade) if v is not None]
    return {
        "rodadas": len(rodadas),
        "regras": regras,
        "qualidade": qualidade,
        "nota": statistics.mean(partes) if partes else None,
        "latencia_p50_s": _p(por_acao, 0.5),
        "latencia_p95_s": _p(por_acao, 0.95),
    }


def resumir(rodadas: list[dict[str, Any]], tags: dict[str, list[str]]) -> dict[str, Any]:
    """Geral, por papel, por tag e por critério (regra que mais falha, critério do juiz mais fraco)."""
    grupos: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in rodadas:
        grupos[f"papel:{r['papel']}"].append(r)
        for t in tags.get(r["cena"], []):
            grupos[f"tag:{t}"].append(r)
    falhas: dict[str, list[bool]] = defaultdict(list)
    for r in rodadas:
        for nome, ok, _ in r["verificacoes"]:
            falhas[nome].append(ok)
    criterios: dict[str, list[int]] = defaultdict(list)
    for r in rodadas:
        for c, n in r.get("juiz", {}).get("notas", {}).items():
            criterios[c].append(n)
    return {
        "geral": _bloco(rodadas),
        "grupos": {k: _bloco(v) for k, v in sorted(grupos.items())},
        "regras": {k: 100 * sum(v) / len(v) for k, v in sorted(falhas.items())},
        "criterios": {k: statistics.mean(v) for k, v in sorted(criterios.items())},
    }
