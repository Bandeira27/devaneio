"""A mesa vista por um jogador: participantes, estado do jogo filtrado e aviso do LLM."""

from __future__ import annotations

from typing import Literal

from pydantic import Field

from devaneio.engine import GameStatus, npc_ids_at
from devaneio.game import Phase, Role
from devaneio.rules import RuleSystem, declared_resources
from devaneio.schema import (
    BeatStatus,
    Campaign,
    Character,
    GameState,
    Id,
    Resource,
    SheetField,
    StrictModel,
    can_see,
)

from .campaign import CampaignSummary

TurnPolicy = Literal["one_action_per_character"]


TURN_POLICY: TurnPolicy = "one_action_per_character"


class PlayerView(StrictModel):
    """Um jogador da mesa, sem o hash do token."""

    id: Id
    name: str
    role: Role
    character_ids: list[Id]


class LlmView(StrictModel):
    """O LLM da mesa como os jogadores o veem.

    O LLM é do processo do servidor (ambiente de quem o roda); os jogadores veem se está ligado
    e para onde o contexto da partida vai, antes de entrar.
    """

    enabled: bool
    description: str | None = None
    notice: str | None = None
    secrets: bool = False  # os segredos dos NPCs vão ao LLM (e a fala dele chega a todos)


class NpcView(StrictModel):
    """Um NPC como o `olhar` o mostra.

    Vivo, hp, se está hostil e os recursos que todos veem. Atributos e disposição numéricos (que
    revelam defesas e o limiar de hostilidade) ficam com o anfitrião.
    """

    alive: bool
    hp: int
    max_hp: int
    hostile: bool
    resources: dict[str, int]


class PlayerStateView(StrictModel):
    """O estado do jogo como um jogador comum o vê.

    Fica de fora: ``rng_seed``/``rng_draws`` (com eles o próximo sorteio seria previsível) e
    ``events`` (vêm por ``EventView``, sem ``data``) e ``known_*`` (o que o grupo já viu: só o Livro, pela
    rota dele, os usa). ``revealed_facts`` vai inteiro: só tem fatos
    já públicos. NPCs só os do local atual e só como ``NpcView``; marcos só os que já começaram.
    Recursos só os que o jogador pode ver (``can_see``): os de ``owner`` só nos personagens dele.
    O anfitrião recebe o ``GameState`` inteiro.
    """

    # Campo novo de GameState só chega aqui se listado em `of` (tests/test_server_models.py obriga).

    state_version: Literal[1]
    campaign_id: Id
    turn: int
    current_location_id: Id
    characters: dict[Id, Character]
    npcs: dict[Id, NpcView]
    beats: dict[Id, BeatStatus]
    revealed_facts: dict[Id, int]

    @classmethod
    def of(
        cls,
        state: GameState,
        campaign: Campaign,
        rules: RuleSystem,
        own: frozenset[str],
    ) -> PlayerStateView:
        """O estado visto por um jogador comum; ``own`` são os ids dos personagens dele."""
        here = state.current_location_id
        hostile_below = rules.dispositions.hostile_below
        declared = declared_resources(rules, campaign)
        return cls(
            state_version=state.state_version,
            campaign_id=state.campaign_id,
            turn=state.turn,
            current_location_id=here,
            characters={
                k: c.model_copy(
                    update={
                        "resources": _visible(declared, c.resources, owner=k in own),
                        "sheet": _visible_sheet(campaign.sheet, c.sheet, owner=k in own),
                    }
                )
                for k, c in state.characters.items()
            },
            npcs={
                k: NpcView(
                    alive=v.alive,
                    hp=v.hp,
                    max_hp=v.max_hp,
                    hostile=v.alive and v.hp > 0 and v.disposition < hostile_below,
                    resources=_visible(declared, v.resources, owner=False),
                )
                for k, v in state.npcs.items()
                if k in npc_ids_at(state, here)
            },
            beats={k: v for k, v in state.beats.items() if v is not BeatStatus.PENDING},
            revealed_facts=state.revealed_facts,
        )


def _visible(declared: list[Resource], values: dict[str, int], *, owner: bool) -> dict[str, int]:
    return {
        r.id: values[r.id]
        for r in declared
        if r.id in values and can_see(r, host=False, owner=owner)
    }


def _visible_sheet(
    fields: list[SheetField], values: dict[str, str], *, owner: bool
) -> dict[str, str]:
    """Os valores da ficha que o jogador lê; o de campo que a campanha tirou fica de fora (na dúvida, não se mostra)."""
    return {
        f.id: values[f.id] for f in fields if f.id in values and can_see(f, host=False, owner=owner)
    }


class ActionInfo(StrictModel):
    """Uma ação própria que quem pediu pode usar: o que a folha de ações mostra (os passos ficam no servidor)."""

    id: Id
    name: str
    description: str
    role: Literal["action", "host"]
    param: Literal["npc", "character", "location"] | None


class TableView(StrictModel):
    """A mesa: campanha, jogadores, turno, estado e o aviso do LLM, como o papel de quem pergunta vê."""

    table_id: Id
    role: Role  # o papel de quem pediu: escolhe o ramo de `state`
    campaign: CampaignSummary
    players: list[PlayerView]
    turn_policy: TurnPolicy
    acted: dict[Id, int]
    revision: int
    status: GameStatus
    # Sala de espera, em andamento, pausada ou encerrada (eixo à parte de ``status``, o desfecho da história).
    phase: Phase
    # Segundos que a partida já rodou (a pausa não conta); o cliente faz o relógio andar sozinho enquanto roda.
    elapsed_seconds: int = Field(ge=0)
    llm: LlmView
    # Por que o grupo não pode descansar agora, só para o anfitrião (a ferramenta é dele); vazio se pode ou para jogador.
    rest_block: str = ""
    you: Id  # o ``player_id`` de quem pediu: o cliente não tem como saber qual PlayerView é o dele
    # As ações próprias que este papel usa: o jogador, as de papel ``action``; o anfitrião, todas.
    actions: list[ActionInfo] = Field(default_factory=list)
    state: GameState | PlayerStateView
