"""Campanha: conteúdo estático que não muda durante a partida."""

from typing import Annotated, Literal

from pydantic import Field

from .common import Id, StrictModel
from .resources import Resource


class Location(StrictModel):
    """Um local da campanha, ligado a outros por `connections`."""

    id: Id
    name: str
    description: str = ""
    # Conexões são direcionais: uma passagem de mão única é válida.
    connections: list[Id] = []
    # Notas do autor: só o anfitrião vê, nunca vão a jogadores nem ao LLM da mesa por padrão.
    private_notes: list[str] = []


class Faction(StrictModel):
    """Uma facção da campanha."""

    id: Id
    name: str
    description: str = ""
    goals: list[str] = []
    private_notes: list[str] = []


class Npc(StrictModel):
    """Um NPC da campanha: onde começa, como se comporta e o que sabe."""

    id: Id
    name: str
    description: str = ""
    location_id: Id | None = None
    faction_id: Id | None = None
    private_notes: list[str] = []
    # Parcial: atributos ausentes recebem o default do sistema de regras ao criar o estado.
    attributes: dict[str, int] = {}
    # Disposição inicial para com o grupo; abaixo de dispositions.hostile_below do sistema, ataca.
    disposition: int = 0
    # Arma com que ataca; sem ela, usa combat.default_weapon do sistema.
    weapon_id: Id | None = None
    # Parcial: valor inicial de recursos; os ausentes começam no default do recurso.
    resources: dict[str, int] = {}


# Condições declarativas avaliadas pelo diretor; todas as de uma lista precisam valer.


class AtLocation(StrictModel):
    """Vale quando o grupo está num local."""

    kind: Literal["at_location"]
    location_id: Id


class NpcDown(StrictModel):
    """Vale quando um NPC caiu."""

    kind: Literal["npc_down"]
    npc_id: Id


class BeatDone(StrictModel):
    """Vale quando um marco foi concluído."""

    kind: Literal["beat_done"]
    beat_id: Id


class TurnAtLeast(StrictModel):
    """Vale a partir de um turno."""

    kind: Literal["turn_at_least"]
    turn: int = Field(ge=0)


class CheckPassed(StrictModel):
    """Algum personagem já passou (sucesso ou sucesso crítico) num teste desta habilidade.

    Testes de NPC não contam. Sem ``location_id``, vale um teste em qualquer lugar (combine com
    ``at_location``); com ele, só conta o teste feito com o grupo nesse local.
    """

    kind: Literal["check_passed"]
    skill_id: Id
    location_id: Id | None = None


Condition = Annotated[
    AtLocation | NpcDown | BeatDone | TurnAtLeast | CheckPassed, Field(discriminator="kind")
]


class Beat(StrictModel):
    """Marco da trama. ``requires`` lista marcos que precisam estar concluídos antes.

    ``activate_when``: condições para passar de pendente a ativo (além dos requisitos);
    vazia, ativa assim que os requisitos estiverem concluídos.
    ``complete_when``: condições para concluir automaticamente; vazia, só conclui por ação
    explícita (o mestre/jogador decide).
    """

    id: Id
    title: str
    description: str = ""
    requires: list[Id] = []
    activate_when: list[Condition] = []
    complete_when: list[Condition] = []
    private_notes: list[str] = []


class FactDef(StrictModel):
    """Informação da campanha que começa privada (só o anfitrião sabe) e pode virar pública.

    ``about`` aponta um NPC, local, facção ou marco e serve só de rótulo de exibição.
    ``reveal_when``: o motor revela o fato quando todas as condições valem; vazia, só o
    anfitrião revela, por comando. O estado guarda apenas quais fatos já foram revelados.
    """

    id: Id
    text: str
    about: Id | None = None
    reveal_when: list[Condition] = []


class Campaign(StrictModel):
    """A campanha: locais, NPCs, marcos e fatos, tudo estático (o que muda fica no `GameState`)."""

    schema_version: Literal[1] = 1
    id: Id
    title: str
    premise: str
    rules_id: Id = "default"
    # Pacote de narração (a voz do narrador); o embutido padrão é o pt-br.
    narration_id: Id = "pt-br"
    start_location_id: Id
    # Acrescentam-se aos recursos do sistema de regras; id repetido com eles é erro de carga.
    resources: list[Resource] = []
    # Listas, não dicts: o parser de JSON achata chave repetida, e id duplicado precisa ser detectado.
    locations: list[Location] = []
    factions: list[Faction] = []
    npcs: list[Npc] = []
    beats: list[Beat] = []
    facts: list[FactDef] = []
