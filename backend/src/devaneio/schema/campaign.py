"""Campanha: conteúdo estático que não muda durante a partida."""

from typing import Literal

from pydantic import Field, field_validator

from .action import MAX_ACTIONS, Action
from .common import Id, ItemName, StrictModel
from .condition_types import (
    MAX_CONDITION_DEPTH,
    AllOf,
    AnyOf,
    AtLocation,
    AttributeAtLeast,
    AttributeAtMost,
    AttributeBound,
    BeatActive,
    BeatDone,
    BeatFailed,
    CarriesItem,
    CharacterHolder,
    CheckPassed,
    Condition,
    FactRevealed,
    Not,
    NpcDown,
    NpcHostile,
    ResourceAtLeast,
    ResourceAtMost,
    ResourceBound,
    ResourceHolder,
    TurnAtLeast,
)
from .resources import Resource
from .rule import MAX_RULES, Rule
from .sheet import MAX_KIT_ITEMS, MAX_SHEET_FIELDS, SheetField
from .talk import NpcTalk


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
    # Como o NPC conversa (falas do autor, conversa livre ou as duas); sem isso, não conversa.
    talk: NpcTalk | None = None
    # A morte deste NPC ganha a cena da caveira na mesa; sem a marca (capangas, inimigos comuns), morre só no texto.
    death_mark: bool = False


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


MAX_LORE_PAGES = 20
MAX_LORE_TITLE = 80
MAX_LORE_TEXT = 2000


class LoreEntry(StrictModel):
    """Uma página da crônica: a história do mundo, que **todo jogador pode ler** no Livro.

    Segredo não vai aqui (use fatos ou ``private_notes``). Os tetos de tamanho existem porque a
    crônica viaja inteira na resposta do Livro e no contexto do copiloto.
    """

    id: Id
    title: str = Field(min_length=1, max_length=MAX_LORE_TITLE)
    text: str = Field(min_length=1, max_length=MAX_LORE_TEXT)


MAX_TEST_SKILLS = 30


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
    # Crônica pública, na ordem em que o autor a escreveu; campanha antiga sem ela segue válida.
    lore: list[LoreEntry] = Field(default=[], max_length=MAX_LORE_PAGES)
    # Regras que citam o mundo desta campanha; somam-se às do sistema (que valem para toda campanha dele).
    rules: list[Rule] = Field(default=[], max_length=MAX_RULES)
    # Ações próprias que citam o mundo desta campanha; somam-se às do sistema.
    actions: list[Action] = Field(default=[], max_length=MAX_ACTIONS)
    # Campos que o jogador preenche na ficha, além de atributos e recursos; campanha antiga sem eles segue válida.
    sheet: list[SheetField] = Field(default=[], max_length=MAX_SHEET_FIELDS)
    # O que todo personagem leva ao nascer (armas pelo id do sistema; o resto é texto livre).
    starting_kit: list[ItemName] = Field(default=[], max_length=MAX_KIT_ITEMS)
    # As habilidades do sistema que o jogador pode testar nesta campanha, pelo id e em qualquer ordem; vazio = todas
    # (campanha antiga segue válida). O motor recusa `testar` fora da lista; atacar usa a habilidade da arma e não depende dela.
    test_skills: list[Id] = Field(default=[], max_length=MAX_TEST_SKILLS)
    # Se a mesa encena a rolagem do dado (mão e d20); desligada, o resultado aparece só em texto. O resultado vem sempre do motor.
    dice_animation: bool = True

    @field_validator("test_skills")
    @classmethod
    def _test_skills_are_unique(cls, value: list[str]) -> list[str]:
        repeated = sorted({x for x in value if value.count(x) > 1})
        if repeated:
            raise ValueError(f"habilidades repetidas em test_skills: {', '.join(repeated)}")
        return value


__all__ = [
    "MAX_CONDITION_DEPTH",
    "MAX_LORE_PAGES",
    "MAX_LORE_TEXT",
    "MAX_LORE_TITLE",
    "MAX_TEST_SKILLS",
    "AllOf",
    "AnyOf",
    "AtLocation",
    "AttributeAtLeast",
    "AttributeAtMost",
    "AttributeBound",
    "Beat",
    "BeatActive",
    "BeatDone",
    "BeatFailed",
    "Campaign",
    "CarriesItem",
    "CharacterHolder",
    "CheckPassed",
    "Condition",
    "FactDef",
    "FactRevealed",
    "Faction",
    "Location",
    "LoreEntry",
    "Not",
    "Npc",
    "NpcDown",
    "NpcHostile",
    "ResourceAtLeast",
    "ResourceAtMost",
    "ResourceBound",
    "ResourceHolder",
    "TurnAtLeast",
]
