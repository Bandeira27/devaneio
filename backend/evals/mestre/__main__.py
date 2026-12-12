"""Régua do mestre.  Uso (de dentro de ``backend/``):

  .venv/bin/python -m evals.mestre cenas                      # lista e monta as cenas, sem modelo
  .venv/bin/python -m evals.mestre rodar --vezes 3 --rotulo qwen3-cpu
  .venv/bin/python -m evals.mestre reavaliar evals/resultados/qwen3-cpu.json
  .venv/bin/python -m evals.mestre comparar evals/resultados/a.json evals/resultados/b.json

O modelo avaliado vem de DEVANEIO_LLM_BASE_URL / _MODEL / _API_KEY / _TIMEOUT, como no jogo.
O juiz, opcional, de DEVANEIO_JUIZ_BASE_URL / _MODEL / _API_KEY; sem ele, só regras e latência.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from devaneio.llm import ChatClient, LlmConfig, OpenAiCompatClient
from devaneio.llm.narration import NARRATOR_SYSTEM
from devaneio.llm.prompts import PROPOSER_SYSTEM

from .cenas import Cena, carregar, montar
from .juiz import julgar
from .nota import resumir
from .regras import verificar
from .rodar import Gravado, rodar

RESULTADOS = Path(__file__).resolve().parents[1] / "resultados"


class _ClienteComCorpoExtra(OpenAiCompatClient):
    """Só na régua: mescla um JSON opcional (ex.: parâmetros de raciocínio) no corpo de cada pedido."""

    def __init__(self, config: LlmConfig, extra: dict[str, Any]) -> None:
        super().__init__(config)
        self.extra = extra

    def _post(self, payload: dict[str, Any]) -> str:
        return super()._post({**payload, **self.extra})


def _cliente(prefixo: str) -> _ClienteComCorpoExtra | None:
    env = {
        k.replace(prefixo, "DEVANEIO_LLM_"): v
        for k, v in os.environ.items()
        if k.startswith(prefixo)
    }
    config = LlmConfig.from_env(env)
    if not config:
        return None
    bruto = os.environ.get(prefixo + "EXTRA_BODY", "").strip()
    extra = json.loads(bruto) if bruto else {}
    if not isinstance(extra, dict):
        raise SystemExit(f"{prefixo}EXTRA_BODY precisa ser um objeto JSON")
    return _ClienteComCorpoExtra(config, extra)


def _assinatura_dos_prompts() -> str:
    return hashlib.sha256((PROPOSER_SYSTEM + NARRATOR_SYSTEM).encode()).hexdigest()[:12]


def _avaliar(
    cenas: list[Cena],
    vezes: int,
    cliente_de: Any,
    juiz: ChatClient | None,
    parcial: Path | None = None,
) -> list[dict[str, Any]]:
    # Só na cópia da régua: grava cada rodada pronta em ``parcial`` e retoma dali se o processo cair.
    rodadas: list[dict[str, Any]] = []
    if parcial is not None and parcial.exists():
        rodadas = json.loads(parcial.read_text(encoding="utf-8"))
        print(f"retomando: {len(rodadas)} rodada(s) já feitas em {parcial.name}", flush=True)
    feitas = {(r["cena"], r["vez"]) for r in rodadas}
    for cena in cenas:
        montada = montar(cena)
        for vez in range(vezes):
            if (cena.id, vez) in feitas:
                continue
            cliente, gravada = cliente_de(cena, vez)
            saida = rodar(montada, cliente)
            if gravada is not None:  # reavaliação: a latência que vale é a da rodada original
                saida["latencias"] = gravada["latencias"]
            saida["vez"] = vez
            saida["verificacoes"] = verificar(cena, saida)
            if juiz is not None:
                saida["juiz"] = julgar(juiz, montada, saida)
            rodadas.append(saida)
            if parcial is not None:
                parcial.parent.mkdir(parents=True, exist_ok=True)
                parcial.write_text(json.dumps(rodadas, ensure_ascii=False), encoding="utf-8")
            falhas = [n for n, ok, _ in saida["verificacoes"] if not ok]
            print(
                f"  {cena.id} #{vez + 1}: {'ok' if not falhas else 'falhou ' + ', '.join(falhas)}",
                flush=True,
            )
    return rodadas


def _gravar(
    caminho: Path, meta: dict[str, Any], cenas: list[Cena], rodadas: list[dict[str, Any]]
) -> None:
    resumo = resumir(rodadas, {c.id: c.tags for c in cenas})
    caminho.parent.mkdir(parents=True, exist_ok=True)
    dado = {"meta": meta, "resumo": resumo, "rodadas": rodadas}
    caminho.write_text(json.dumps(dado, ensure_ascii=False, indent=1), encoding="utf-8")
    _imprimir(resumo)
    print(f"\nresultado em {caminho}")


def _fmt(v: float | None, casas: int = 0) -> str:
    return "-" if v is None else f"{v:.{casas}f}"


def _imprimir(resumo: dict[str, Any]) -> None:
    print("\n                    nota  regras  qualidade  p50(s)  p95(s)")
    for nome, b in [("geral", resumo["geral"]), *resumo["grupos"].items()]:
        print(
            f"{nome:<18} {_fmt(b['nota']):>5} {_fmt(b['regras']):>7} {_fmt(b['qualidade']):>10}"
            f" {_fmt(b['latencia_p50_s'], 1):>7} {_fmt(b['latencia_p95_s'], 1):>7}"
        )
    print("\nregras (% de acerto):", ", ".join(f"{k} {v:.0f}" for k, v in resumo["regras"].items()))
    if resumo["criterios"]:
        print(
            "juiz (média 1-5):", ", ".join(f"{k} {v:.1f}" for k, v in resumo["criterios"].items())
        )


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="evals.mestre", description="Régua do mestre de IA")
    sub = p.add_subparsers(dest="comando", required=True)
    sub.add_parser("cenas", help="lista e monta as cenas, sem chamar modelo")
    r = sub.add_parser("rodar", help="roda o modelo configurado nas cenas")
    r.add_argument("--vezes", type=int, default=3, help="rodadas por cena (a narração varia)")
    r.add_argument("--rotulo", required=True, help="nome do resultado, ex.: qwen3-cpu-prompt-v2")
    r.add_argument("--cenas", help="ids separados por vírgula (padrão: todas)")
    a = sub.add_parser("reavaliar", help="refaz regras e juiz sobre respostas gravadas")
    a.add_argument("entrada", type=Path)
    a.add_argument("--saida", type=Path)
    c = sub.add_parser("comparar", help="compara dois resultados")
    c.add_argument("a", type=Path)
    c.add_argument("b", type=Path)
    args = p.parse_args(argv)

    todas = carregar()
    if args.comando == "cenas":
        for cena in todas:
            m = montar(cena)
            extra = f" -> {len(m.eventos)} evento(s)" if cena.papel == "narrar" else ""
            print(
                f"{cena.id:<28} {cena.papel:<7} {'grupo' if cena.grupo else 'solo ':<5} {cena.titulo}{extra}"
            )
        print(f"\n{len(todas)} cenas montadas sem erro")
        return 0

    juiz = _cliente("DEVANEIO_JUIZ_")
    if args.comando == "rodar":
        candidato = _cliente("DEVANEIO_LLM_")
        if candidato is None:
            print("configure DEVANEIO_LLM_BASE_URL e DEVANEIO_LLM_MODEL", file=sys.stderr)
            return 2
        cenas = [c for c in todas if not args.cenas or c.id in args.cenas.split(",")]
        meta = {
            "rotulo": args.rotulo,
            "modelo": candidato.description,
            "juiz": juiz.description if juiz else None,
            "extra_body": candidato.extra,
            "extra_body_juiz": juiz.extra if juiz else None,
            "prompts": _assinatura_dos_prompts(),
            "vezes": args.vezes,
            "quando": datetime.now(UTC).isoformat(timespec="seconds"),
        }
        print(f"avaliando {candidato.description} em {len(cenas)} cenas x {args.vezes}")
        parcial = RESULTADOS / "parcial" / f"{args.rotulo}.json"
        rodadas = _avaliar(cenas, args.vezes, lambda _cena, _vez: (candidato, None), juiz, parcial)
        _gravar(RESULTADOS / f"{args.rotulo}.json", meta, cenas, rodadas)
        return 0

    if args.comando == "reavaliar":
        antigo = json.loads(args.entrada.read_text(encoding="utf-8"))
        gravadas = {(g["cena"], g["vez"]): g for g in antigo["rodadas"]}
        ids = {cena for cena, _ in gravadas}
        cenas = [c for c in todas if c.id in ids]
        vezes = 1 + max(v for _, v in gravadas)

        def cliente_de(cena: Cena, vez: int) -> tuple[ChatClient, dict[str, Any]]:
            g = gravadas[(cena.id, vez)]
            return Gravado(g["cruas"]), g

        meta = {**antigo["meta"], "reavaliado": datetime.now(UTC).isoformat(timespec="seconds")}
        meta["juiz"] = juiz.description if juiz else None
        rodadas = _avaliar(cenas, vezes, cliente_de, juiz)
        _gravar(args.saida or args.entrada, meta, cenas, rodadas)
        return 0

    a_res, b_res = (json.loads(x.read_text(encoding="utf-8")) for x in (args.a, args.b))
    print(
        f"A = {a_res['meta']['rotulo']} ({a_res['meta']['modelo']}, prompts {a_res['meta']['prompts']})"
    )
    print(
        f"B = {b_res['meta']['rotulo']} ({b_res['meta']['modelo']}, prompts {b_res['meta']['prompts']})\n"
    )
    print(f"{'':<32} {'A':>7} {'B':>7} {'B-A':>7}")
    blocos = {"geral": a_res["resumo"]["geral"], **a_res["resumo"]["grupos"]}
    blocos_b = {"geral": b_res["resumo"]["geral"], **b_res["resumo"]["grupos"]}
    for nome, bloco in blocos.items():
        for campo in ("nota", "regras", "qualidade", "latencia_p95_s"):
            va, vb = bloco.get(campo), blocos_b.get(nome, {}).get(campo)
            if va is None and vb is None:
                continue
            delta = "-" if va is None or vb is None else f"{vb - va:+.1f}"
            print(f"{nome + ' ' + campo:<32} {_fmt(va, 1):>7} {_fmt(vb, 1):>7} {delta:>7}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
