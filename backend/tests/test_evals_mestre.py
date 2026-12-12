"""A régua do mestre continua de pé: cenas montam no motor atual e as regras separam bom de ruim.

Sem rede e sem modelo: as respostas vêm de ``evals/mestre/gabarito`` (escritas à mão).
"""

import json

import pytest
from evals.mestre.cenas import PASTA_CENAS, carregar, montar
from evals.mestre.regras import verificar
from evals.mestre.rodar import Gravado, rodar

GABARITO = PASTA_CENAS.parent / "gabarito"
CENAS = carregar()


def _gravadas(nome):
    dado = json.loads((GABARITO / nome).read_text(encoding="utf-8"))
    return {r["cena"]: r["cruas"] for r in dado["rodadas"]}


@pytest.mark.parametrize("cena", CENAS, ids=lambda c: c.id)
def test_cena_monta_no_motor(cena):
    montar(cena)  # CommandError aqui = o motor mudou e a cena precisa de ajuste


@pytest.mark.parametrize("cena", CENAS, ids=lambda c: c.id)
def test_resposta_boa_passa_em_todas_as_regras(cena):
    saida = rodar(montar(cena), Gravado(_gravadas("piloto-boas.json")[cena.id]))
    assert [n for n, ok, _ in verificar(cena, saida) if not ok] == []


def test_respostas_ruins_sao_pegas():
    ruins = _gravadas("piloto-ruins.json")
    pegas = set()
    for cena in CENAS:
        saida = rodar(montar(cena), Gravado(ruins[cena.id]))
        if not all(ok for _, ok, _ in verificar(cena, saida)):
            pegas.add(cena.id)
    # As de memória que passam aqui são de propósito: só o juiz enxerga contradição com o passado.
    assert set(ruins) - pegas == {
        "n-memoria-irmao",
        "p-memoria-conversa",
        "p-memoria-ataque",
        "p-grupo-colega-caido",
    }
