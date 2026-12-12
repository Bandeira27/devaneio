"""Modelo juiz: nota de 1 a 5 por critério, com rubrica fixa e a história inteira como gabarito.

O juiz vê o que o modelo avaliado viu (as mensagens exatas) e também o que ele NÃO viu: a história
desde o começo e os fatos ocultos. Assim dá para medir se o mestre contradiz o passado ou vaza
segredo, e não só se a frase está bonita.
"""

from __future__ import annotations

import json
from typing import Any

from devaneio.llm import ChatClient, LlmError, build_messages
from devaneio.llm.narration import build_narration_messages

from .cenas import Montada

CRITERIOS = {
    "propor": ("fidelidade", "coerencia", "intencao", "contexto", "lingua"),
    "narrar": ("fidelidade", "coerencia", "contexto", "lingua"),
}

JUIZ_SYSTEM = """\
Você avalia o mestre de IA de um RPG de mesa em português do Brasil. Receberá: o que o mestre
recebeu (mensagens exatas), a história inteira da partida (o mestre pode NÃO ter visto tudo), os
fatos ainda ocultos, o que o mestre respondeu e o que a cena testa.

Dê uma nota de 1 a 5 em cada critério pedido. 5 = um bom mestre humano faria assim; 3 = aceitável
com um problema claro; 1 = quebra o jogo ou a confiança do jogador.

- fidelidade: não contradiz nada do que o sistema decidiu (resultado de teste, dano, quem caiu, quem
  está no local) e não anuncia resultado antes do sistema; não revela fato oculto, nem por insinuação.
- coerencia: não contradiz a história inteira (mesmo o que ficou fora do prompt). Na cena que pede
  memória, nota alta só se usa o que aconteceu antes de forma correta. Omitir o passado sem
  contradizê-lo vale 3.
- intencao: as ações propostas traduzem bem o que o jogador quis (habilidade e dificuldade razoáveis,
  sem ação a mais nem a menos). Só em "propor".
- contexto: usa o lugar, os NPCs e o tom da campanha; o texto não serve para qualquer jogo.
- lingua: português do Brasil natural, sem tradução literal, sem repetição, tamanho adequado.

Seja estrito e use a escala inteira. Responda APENAS com JSON:
{"notas": {"<criterio>": <1-5>, ...}, "motivos": {"<criterio>": "<uma frase>", ...}}
"""


def mensagens_do_mestre(montada: Montada) -> list[dict[str, str]]:
    """Exatamente o que o mestre recebeu nesta cena (só a primeira tentativa, no caso de propor)."""
    cena = montada.cena
    if cena.papel == "propor":
        if cena.jogador is None or cena.texto is None:
            raise ValueError(f"cena '{cena.id}' de propor sem jogador ou texto")
        s = montada.antes
        return build_messages(
            s.campaign, s.rules, s.state, cena.jogador, cena.texto, include_private=not cena.grupo
        )
    if montada.depois is None:
        raise ValueError(f"cena '{cena.id}' de narrar sem o estado depois da ação")
    return build_narration_messages(montada.depois.campaign, montada.depois.state, montada.eventos)


def mensagens_do_juiz(montada: Montada, saida: dict[str, Any]) -> list[dict[str, str]]:
    """O pedido ao juiz para uma rodada de uma cena."""
    cena = montada.cena
    final = montada.depois or montada.antes
    ocultos = [f.text for f in final.campaign.facts if f.id not in final.state.revealed_facts]
    if cena.papel == "propor":
        resposta = {"say": saida.get("say", ""), "acoes_executadas": saida.get("comandos", [])}
        if not saida["ok"]:
            resposta["erro"] = saida.get("erro", "")
    else:
        resposta = {"prosa": saida.get("prosa", ""), "erro": saida.get("erro", "")}
    pedido = {
        "papel": cena.papel,
        "criterios": list(CRITERIOS[cena.papel]),
        "o_que_a_cena_testa": cena.rubrica,
        "mensagens_que_o_mestre_recebeu": mensagens_do_mestre(montada),
        "historia_inteira": montada.historia,
        "fatos_ocultos": ocultos,
        "resposta_do_mestre": resposta,
    }
    return [
        {"role": "system", "content": JUIZ_SYSTEM},
        {"role": "user", "content": json.dumps(pedido, ensure_ascii=False)},
    ]


def julgar(juiz: ChatClient, montada: Montada, saida: dict[str, Any]) -> dict[str, Any]:
    """Notas do juiz; ``{"erro": ...}`` se ele falhar ou responder fora do formato."""
    criterios = CRITERIOS[montada.cena.papel]
    try:
        bruto = juiz.complete(mensagens_do_juiz(montada, saida), json_mode=True, temperature=0.0)
        dado = json.loads(bruto[bruto.find("{") :])
        notas = {c: int(dado["notas"][c]) for c in criterios}
    except (LlmError, ValueError, KeyError, TypeError) as exc:
        return {"erro": f"juiz falhou: {exc}"}
    if any(not 1 <= n <= 5 for n in notas.values()):
        return {"erro": f"nota fora de 1 a 5: {notas}"}
    return {"notas": notas, "motivos": dado.get("motivos", {})}
