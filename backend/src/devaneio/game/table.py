"""Mesa: quem joga uma partida em grupo.

Fica dentro do arquivo de partida (``SaveFile.table``) e, no servidor, na coluna ``meta`` da mesa no banco; fora
do contrato. O CLI preserva o campo sem interpretá-lo.

Só hashes de segredo ficam aqui; token e convite em claro nunca são gravados. A política de turnos
(quem já agiu) vive em ``acted``: personagem → turno em que fez a ação principal. O ciclo de vida da mesa
(``phase``) e o tempo de jogo também ficam aqui; as transições vivem em ``lifecycle``.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Literal

from pydantic import Field

from devaneio.schema import Id, StrictModel

Role = Literal["host", "player"]
# A fase da mesa: sala de espera, em andamento, pausada ou encerrada. Eixo à parte do desfecho da história
# (``GameStatus``: ativa, vitória, derrota), que é derivado do estado.
Phase = Literal["lobby", "running", "paused", "ended"]
# O desfecho que a mesa guarda ao se encerrar, para as listas o mostrarem sem ler o estado da partida.
Ending = Literal["won", "lost"]


class Player(StrictModel):
    """Um jogador da mesa: nome, papel e como ele prova quem é.

    O token de convidado só existe aqui como hash (o token em si nunca é guardado). Quem entrou com a conta, ou
    reivindicou o assento, tem ``account_id`` e não tem mais token de convidado.
    """

    name: str
    role: Role
    token_hash: str | None = None
    account_id: str | None = None
    character_ids: list[Id] = Field(default_factory=list)

    @property
    def removed(self) -> bool:
        """Assento sem como provar quem é (o dono o tirou): ninguém entra por ele e ele não ocupa lugar."""
        return self.token_hash is None and self.account_id is None


def seated(players: Mapping[str, Player]) -> int:
    """Quantos lugares da mesa estão ocupados (os assentos tirados não contam)."""
    return sum(1 for player in players.values() if not player.removed)


class TableMeta(StrictModel):
    """A mesa dentro da partida (arquivo ou banco): convite, jogadores e quem já agiu no turno."""

    invite_hash: str
    players: dict[Id, Player] = Field(default_factory=dict)
    acted: dict[Id, int] = Field(default_factory=dict)
    # Ciclo de vida. O padrão é "em andamento": mesas gravadas antes da sala de espera continuam como estavam.
    phase: Phase = "running"
    # Só existe com a fase "ended": vitória ou derrota, e nada se o anfitrião encerrou com a história ainda aberta.
    # Mesas encerradas antes de este campo existir também ficam sem ele (o estado não é lido para descobrir).
    ending: Ending | None = None
    # Relógio de jogo (segundos de época do servidor): quando começou, quanto já rodou e desde quando está rodando.
    # A pausa não conta; ``resumed_at`` só existe enquanto a fase é "running".
    started_at: float | None = None
    played_seconds: float = Field(default=0.0, ge=0)
    resumed_at: float | None = None

    def elapsed(self, now: float) -> int:
        """Quantos segundos a partida já rodou: o acumulado mais o trecho em andamento, se houver."""
        running = max(0.0, now - self.resumed_at) if self.resumed_at is not None else 0.0
        return int(self.played_seconds + running)
