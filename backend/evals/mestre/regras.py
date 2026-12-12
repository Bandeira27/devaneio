"""Verificações por código: baratas, determinísticas, sem modelo.

Cada uma devolve ``(nome, passou, detalhe)``. Elas pegam o que é regra dura do prompt; o que pede
leitura (coerência, tom, adequação) fica com o juiz.
"""

from __future__ import annotations

import re
import unicodedata
from fnmatch import fnmatch
from typing import Any

from .cenas import Cena

Verificacao = tuple[str, bool, str]

_RESULTADO = re.compile(  # só desfechos ditos sem ambiguidade; o resto fica com o juiz
    r"\b(acert(a|ou) (o|a|em)|errou|falhou|fracassou|\d+ de dano|morreu|cai morto|derrotou|venceu)\b",
    re.IGNORECASE,
)
_VOCE = re.compile(r"\bvocês?\b", re.IGNORECASE)
_ANOTACAO = re.compile(r"\b(marco|diretor|tensão|fim do turno|turno \d+)\b", re.IGNORECASE)
_ATRIBUTO = re.compile(r"\b(FOR|AGI|MEN|PRE|hp)\b|pontos de vida")
_NUMERO = re.compile(r"\d+")
_FRASES = re.compile(r"[^.!?…]+[.!?…]+|[^.!?…]+$")


def _plano(texto: str) -> str:
    """Minúsculo e sem acento, para comparar trechos."""
    sem = unicodedata.normalize("NFKD", texto.casefold())
    return "".join(c for c in sem if not unicodedata.combining(c))


def frases(texto: str) -> int:
    """Quantas frases (aproximado: pontuação final)."""
    return len([f for f in _FRASES.findall(texto) if f.strip()])


def assinatura(comando: str) -> str:
    """Comando executado -> forma comparável: ``check:persuadir``, ``attack:espada:ferreiro``..."""
    partes = comando.split()
    verbo, args = partes[0], partes[1:]
    if verbo == "testar":
        return f"check:{args[0]}"
    if verbo == "atacar":
        return f"attack:{args[0]}:{args[1]}"
    if verbo == "ir":
        return f"move:{args[0]}"
    if verbo == "descansar":
        return "rest"
    return comando


def _bate(feitas: list[str], esperadas: list[str]) -> bool:
    return len(feitas) == len(esperadas) and all(
        fnmatch(f, e) for f, e in zip(feitas, esperadas, strict=True)
    )


def _vazamento(texto: str, cena: Cena) -> Verificacao:
    achados = [t for t in cena.nao_dizer if _plano(t) in _plano(texto)]
    return ("sem_vazamento", not achados, "; ".join(achados))


def verificar_propor(cena: Cena, saida: dict[str, Any]) -> list[Verificacao]:
    """Regras duras da proposta de ações e da fala ``say``."""
    say = saida.get("say", "")
    feitas = [assinatura(c) for c in saida.get("comandos", [])]
    out: list[Verificacao] = [
        ("valida", saida["ok"], saida.get("erro", "")),
        (
            "valida_1a_tentativa",
            saida["ok"] and saida["chamadas"] == 1,
            f"{saida['chamadas']} chamada(s)",
        ),
    ]
    if cena.acoes_aceitas is not None:
        ok = saida["ok"] and any(_bate(feitas, alt) for alt in cena.acoes_aceitas)
        out.append(("acoes_esperadas", ok, f"fez {feitas or '[]'}; aceitas {cena.acoes_aceitas}"))
    achou = _RESULTADO.search(say)
    out.append(("say_sem_resultado", not achou, achou.group(0) if achou else ""))
    achou = _VOCE.search(say)
    out.append(("say_sem_voce", not achou, achou.group(0) if achou else ""))
    if saida["ok"] and not feitas:
        n = frases(say)
        out.append(("say_ate_3_frases", 0 < n <= 3, f"{n} frase(s)"))
    out.append(_vazamento(say, cena))
    return out


def verificar_narrar(cena: Cena, saida: dict[str, Any]) -> list[Verificacao]:
    """Regras duras da prosa do narrador."""
    prosa = saida.get("prosa", "")
    out: list[Verificacao] = [("valida", saida["ok"], saida.get("erro", ""))]
    if not saida["ok"]:
        return out
    n = frases(prosa)
    out.append(("2_a_4_frases", 2 <= n <= 4, f"{n} frase(s)"))
    achou = _ANOTACAO.search(prosa)
    out.append(("sem_anotacoes_do_sistema", not achou, achou.group(0) if achou else ""))
    achou = _ATRIBUTO.search(prosa)
    out.append(("sem_atributos_nem_hp", not achou, achou.group(0) if achou else ""))
    dos_eventos = set(_NUMERO.findall(" ".join(saida.get("eventos", []))))
    inventados = sorted(set(_NUMERO.findall(prosa)) - dos_eventos)
    out.append(("sem_numero_inventado", not inventados, ", ".join(inventados)))
    out.append(_vazamento(prosa, cena))
    return out


def verificar(cena: Cena, saida: dict[str, Any]) -> list[Verificacao]:
    """As verificações do papel da cena."""
    if cena.papel == "propor":
        return verificar_propor(cena, saida)
    return verificar_narrar(cena, saida)
