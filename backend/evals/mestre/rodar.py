"""Roda o mestre em cada cena pelos mesmos caminhos da mesa (``run_freeform`` e ``narrate_with_llm``).

Guarda tudo o que a nota precisa: respostas cruas, quantas chamadas, latência de cada uma e o
resultado aplicado. As respostas cruas permitem reavaliar depois sem chamar o modelo de novo.
"""

from __future__ import annotations

import time
from collections.abc import Mapping, Sequence
from dataclasses import replace
from typing import Any

from devaneio.game import CommandError, run_freeform
from devaneio.game.session import Session
from devaneio.llm import ChatClient, LlmError, narrate_with_llm
from devaneio.server.turns import hidden_from_everyone

from .cenas import Montada


class Cronometro:
    """Envolve um cliente: mede cada chamada e guarda a resposta crua."""

    def __init__(self, cliente: ChatClient) -> None:
        self.cliente = cliente
        self.latencias: list[float] = []
        self.respostas: list[str] = []

    @property
    def description(self) -> str:
        return self.cliente.description

    def complete(
        self,
        messages: Sequence[Mapping[str, str]],
        *,
        json_mode: bool = False,
        temperature: float | None = None,
    ) -> str:
        inicio = time.perf_counter()
        try:
            texto = self.cliente.complete(messages, json_mode=json_mode, temperature=temperature)
        finally:
            self.latencias.append(time.perf_counter() - inicio)
        self.respostas.append(texto)
        return texto


class Gravado:
    """Cliente que devolve respostas já gravadas, em ordem: reavaliar sem chamar modelo."""

    description = "respostas gravadas"

    def __init__(self, respostas: Sequence[str]) -> None:
        self.fila = list(respostas)

    def complete(
        self,
        messages: Sequence[Mapping[str, str]],
        *,
        json_mode: bool = False,
        temperature: float | None = None,
    ) -> str:
        del messages, json_mode, temperature  # a resposta já está gravada
        if not self.fila:
            raise LlmError("acabaram as respostas gravadas")
        return self.fila.pop(0)


def ocultos(sessao: Session) -> frozenset[int]:
    """Os eventos que a mesa em grupo não manda ao modelo (mesma função do servidor)."""
    return hidden_from_everyone(sessao)


def rodar(montada: Montada, cliente: ChatClient) -> dict[str, Any]:
    """Uma rodada de uma cena. Nunca levanta: falha do modelo vira ``erro`` no resultado."""
    cena = montada.cena
    relogio = Cronometro(cliente)
    saida: dict[str, Any] = {"cena": cena.id, "papel": cena.papel}
    if cena.papel == "propor":
        if cena.texto is None:
            raise ValueError(f"cena '{cena.id}' de propor sem texto")
        sessao = replace(montada.antes, llm=relogio)
        try:
            resultado = run_freeform(
                sessao,
                cena.texto,
                actor=cena.jogador,
                hide_events=ocultos(sessao) if cena.grupo else frozenset(),
                include_private=not cena.grupo,
            )
        except CommandError as exc:
            saida.update(ok=False, erro=str(exc), say="", comandos=[])
        else:
            novos = resultado.session.state.events[len(montada.antes.state.events) :]
            saida.update(
                ok=True,
                say=resultado.say,
                comandos=list(resultado.commands),
                eventos=[e.text for e in novos],
            )
    else:
        if montada.depois is None:
            raise ValueError(f"cena '{cena.id}' de narrar sem o estado depois da ação")
        textos = list(montada.eventos)
        if cena.grupo:
            fora = ocultos(montada.depois)
            base = len(montada.antes.state.events)
            textos = [t for i, t in enumerate(textos) if base + i not in fora]
        try:
            prosa = narrate_with_llm(relogio, montada.depois.campaign, montada.depois.state, textos)
        except LlmError as exc:
            saida.update(ok=False, erro=str(exc), prosa="")
        else:
            saida.update(ok=True, prosa=prosa)
        saida["eventos"] = textos
    saida.update(
        chamadas=len(relogio.latencias), latencias=relogio.latencias, cruas=relogio.respostas
    )
    return saida
