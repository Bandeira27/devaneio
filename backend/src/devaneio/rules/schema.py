"""Sistema de regras como dados: atributos, dificuldades, habilidades, armas, modificadores.

Fórmulas são strings na linguagem de ``expression``. A sintaxe é validada aqui (campo a
campo, pelo Pydantic); os identificadores são conferidos contra os atributos declarados em
``validation.validate_rules``.
"""

from enum import StrEnum
from typing import Annotated, Literal

from pydantic import AfterValidator, Field, model_validator

from devaneio.schema.action import MAX_ACTIONS, Action
from devaneio.schema.common import AttrId, Id, StrictModel
from devaneio.schema.resources import Resource
from devaneio.schema.rule import MAX_RULES, Rule

from .expression import ExpressionError, parse


def _check_syntax(text: str) -> str:
    try:
        parse(text)
    except ExpressionError as exc:
        raise ValueError(f"fórmula inválida: {exc}") from None
    return text


Formula = Annotated[str, AfterValidator(_check_syntax)]


class Attribute(StrictModel):
    """Um atributo dos personagens, com limites e valor padrão."""

    id: AttrId
    name: str
    description: str = ""
    min: int = 1
    max: int = 5
    default: int = 2

    @model_validator(mode="after")
    def _default_within_range(self) -> "Attribute":
        if not self.min <= self.default <= self.max:
            raise ValueError(f"default ({self.default}) fora do intervalo [{self.min}, {self.max}]")
        return self


class Difficulty(StrictModel):
    """Um nível de dificuldade, com o valor que o teste precisa alcançar."""

    id: Id
    name: str
    value: int


class Skill(StrictModel):
    """Uma habilidade testável.

    A fórmula é completa (``2d6 + FOR``): sem caso especial no interpretador para 'o atributo da
    habilidade'.
    """

    id: Id
    name: str
    formula: Formula
    description: str = ""


class Weapon(StrictModel):
    """Uma arma: a habilidade que a usa e a fórmula de dano."""

    id: Id
    name: str
    damage: Formula
    skill: Id = Field(description="habilidade testada ao atacar com esta arma")
    description: str = ""


class Modifier(StrictModel):
    """Modificador situacional aplicável a qualquer teste (vantagem +2, desvantagem -2)."""

    id: Id
    name: str
    value: int


class CheckOutcome(StrEnum):
    """O grau de resultado de um teste."""

    CRITICAL_FAILURE = "critical_failure"
    FAILURE = "failure"
    SUCCESS = "success"
    CRITICAL_SUCCESS = "critical_success"


class Outcomes(StrictModel):
    """Os graus de resultado de um teste, por margem.

    A margem é total menos dificuldade: < 0 é falha, >= 0 sucesso; os críticos são as caudas.
    """

    critical_failure_margin: int = Field(description="margem <= este valor é falha crítica")
    critical_success_margin: int = Field(description="margem >= este valor é sucesso crítico")

    @model_validator(mode="after")
    def _thresholds_make_sense(self) -> "Outcomes":
        if not self.critical_failure_margin < 0 < self.critical_success_margin:
            raise ValueError(
                "critical_failure_margin deve ser negativo e critical_success_margin positivo"
            )
        return self


class Combat(StrictModel):
    """Regras de combate: dificuldade dos ataques, arma padrão e se caído age."""

    attack_difficulty: Id = Field(description="dificuldade dos ataques (jogadores e NPCs)")
    default_weapon: Id | None = Field(
        default=None, description="arma de quem não declara nenhuma (NPCs); None exige weapon_id"
    )
    fallen_can_act: bool = Field(
        default=False,
        description="personagem com hp 0 (fora de combate) ainda pode agir; por padrão não",
    )


class Dispositions(StrictModel):
    """Quando um NPC passa a atacar o grupo."""

    hostile_below: int = Field(description="NPC com disposition abaixo disto ataca o grupo")


class Rest(StrictModel):
    """Quanto o descanso cura."""

    heal: Formula = Field(description="hp recuperado por personagem ao descansar")


class RuleSystem(StrictModel):
    """Um sistema de regras completo, descrito só por dados."""

    schema_version: Literal[1] = 1
    id: Id
    name: str
    description: str = ""
    attributes: list[Attribute] = Field(min_length=1)
    # Total de pontos que um personagem de jogador distribui entre os atributos na criação: a soma tem de ser
    # exatamente este número. ``None`` deixa só o mínimo e o máximo de cada atributo limitarem. NPCs não contam.
    attribute_budget: int | None = Field(
        default=None,
        description="soma exata dos atributos de um personagem de jogador novo; ausente não limita o total",
    )
    difficulties: list[Difficulty] = Field(min_length=1)
    skills: list[Skill] = Field(min_length=1)
    weapons: list[Weapon] = []
    modifiers: list[Modifier] = []
    # Valem para toda campanha deste sistema; a campanha pode acrescentar os seus.
    resources: list[Resource] = []
    # Regras gerais do sistema ("estresse sobe ao fim do turno"); não citam locais, NPCs, marcos nem
    # fatos, que só a campanha tem. As da campanha rodam depois destas.
    rules: list[Rule] = Field(default=[], max_length=MAX_RULES)
    # Verbos próprios do sistema (``usar <ação>``), montados com as primitivas do motor; os da campanha somam-se a estes.
    actions: list[Action] = Field(default=[], max_length=MAX_ACTIONS)
    outcomes: Outcomes
    combat: Combat
    dispositions: Dispositions
    rest: Rest
    max_hp: Formula = Field(description="fórmula de max_hp na criação do personagem")
