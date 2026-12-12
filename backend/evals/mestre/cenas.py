"""Cenas de teste do mestre.

O estado de cada cena sai de comandos reais do motor (``preparo``) sobre uma campanha e uma semente
fixas, nunca de JSON escrito à mão: quando o prompt ou o motor mudam, a cena acompanha sozinha, e o
modelo recebe exatamente o que receberia na mesa.
"""

from __future__ import annotations

import json
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

from devaneio.game import Session, execute, new_game

PASTA_CENAS = Path(__file__).parent / "cenas"
CAMPANHAS = Path(__file__).resolve().parents[3] / "campaigns"
PAPEIS = ("propor", "narrar")


@dataclass(frozen=True)
class Cena:
    """Uma situação de jogo e o que se espera do mestre nela."""

    id: str
    papel: str  # "propor" (texto livre -> ações) ou "narrar" (eventos -> prosa)
    titulo: str
    preparo: list[str]
    rubrica: str  # o que o juiz deve olhar nesta cena, além dos critérios gerais
    campanha: str = "sombra-do-vale"
    semente: int = 7
    grupo: bool = False  # mesa em grupo: sem segredos no prompt e sem eventos ocultos
    jogador: str | None = None  # propor: quem fala
    texto: str | None = None  # propor: o que o jogador escreveu
    acao: str | None = None  # narrar: comando cujo lote de eventos é narrado
    acoes_aceitas: list[list[str]] | None = None  # propor: alternativas, ex. [["check:persuadir"]]
    nao_dizer: list[str] = field(default_factory=list)  # trechos que não podem aparecer no texto
    tags: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class Montada:
    """A cena pronta: a sessão antes da jogada e, em ``narrar``, a sessão depois e os eventos novos."""

    cena: Cena
    antes: Session
    depois: Session | None = None
    eventos: tuple[str, ...] = ()

    @property
    def historia(self) -> list[str]:
        """Tudo o que aconteceu desde o começo: o juiz vê, o modelo só vê o que o prompt leva."""
        final = self.depois or self.antes
        return [e.text for e in final.state.events]


def carregar(pasta: Path = PASTA_CENAS) -> list[Cena]:
    """Todas as cenas de ``pasta`` (um arquivo JSON por papel), com ids únicos."""
    cenas: list[Cena] = []
    for arquivo in sorted(pasta.glob("*.json")):
        for dado in json.loads(arquivo.read_text(encoding="utf-8")):
            cena = Cena(**dado)
            if cena.papel not in PAPEIS:
                raise ValueError(f"{arquivo.name}: {cena.id}: papel desconhecido {cena.papel!r}")
            if cena.papel == "propor" and not (cena.jogador and cena.texto):
                raise ValueError(f"{arquivo.name}: {cena.id}: propor precisa de jogador e texto")
            if cena.papel == "narrar" and not cena.acao:
                raise ValueError(f"{arquivo.name}: {cena.id}: narrar precisa de acao")
            cenas.append(cena)
    ids = [c.id for c in cenas]
    repetidos = {i for i in ids if ids.count(i) > 1}
    if repetidos:
        raise ValueError(f"ids repetidos: {sorted(repetidos)}")
    return cenas


def montar(cena: Cena) -> Montada:
    """Roda o preparo no motor; ``CommandError`` se algum comando não vale mais (cena quebrada)."""
    pasta = Path(tempfile.mkdtemp(prefix="devaneio-eval-"))
    sessao = new_game(
        CAMPANHAS / f"{cena.campanha}.json", pasta / "partida.json", seed=cena.semente
    )
    for linha in cena.preparo:
        sessao, _ = execute(sessao, linha)
    if cena.papel == "propor":
        return Montada(cena, sessao)
    if cena.acao is None:
        raise ValueError(f"cena '{cena.id}' de narrar não tem ação")
    depois, _ = execute(sessao, cena.acao)
    novos = tuple(e.text for e in depois.state.events[len(sessao.state.events) :])
    return Montada(cena, sessao, depois, novos)
