"""Ações próprias do autor: verbos do sistema montados com as primitivas do motor, tudo dado.

Uma ação é uma lista de passos (``steps``) que um comando dispara (``usar <ação>``): os efeitos das regras, mais o
teste de habilidade (``check``, com os passos de quando passa e de quando falha) e o movimento (``move``). Não há laço
nem ação que chama ação, então ela termina sozinha. Nada aqui executa: quem roda é ``engine/custom_action.py``.
"""

from typing import Annotated, Literal

from pydantic import Field, model_validator

from .common import Id, StrictModel
from .rule import (
    BeatEffect,
    ChangeDisposition,
    ChangeResource,
    DamageEffect,
    HealEffect,
    ItemEffect,
    RevealFact,
    SetResource,
)

# Passos por ação, contando os de dentro de ``on_pass`` e ``on_fail``: o mesmo teto dos efeitos de uma regra.
MAX_ACTION_STEPS = 16
MAX_ACTIONS = 100


class MoveStep(StrictModel):
    """O grupo vai a um local ligado ao atual, como o comando ``ir``; sem ``to_location_id``, ao local escolhido."""

    effect: Literal["move"]
    to_location_id: Id | None = None


# Os passos que cabem dentro dos ramos de um teste: efeitos e movimento, nunca outro teste.
Leaf = Annotated[
    ChangeResource
    | SetResource
    | DamageEffect
    | HealEffect
    | ChangeDisposition
    | ItemEffect
    | RevealFact
    | BeatEffect
    | MoveStep,
    Field(discriminator="effect"),
]


class CheckStep(StrictModel):
    """Teste de habilidade de quem usa a ação; ``on_pass`` roda se passar, ``on_fail`` se falhar."""

    effect: Literal["check"]
    skill: Id
    difficulty: Id
    on_pass: list[Leaf] = []
    on_fail: list[Leaf] = []


Step = Annotated[
    ChangeResource
    | SetResource
    | DamageEffect
    | HealEffect
    | ChangeDisposition
    | ItemEffect
    | RevealFact
    | BeatEffect
    | MoveStep
    | CheckStep,
    Field(discriminator="effect"),
]


class Action(StrictModel):
    """Uma ação própria: quem pode usá-la, o que ela pede e os passos.

    ``role``: ``action`` gasta a ação principal do jogador; ``host`` é só do anfitrião. ``llm`` diz se o mestre de IA
    pode propô-la. ``param`` é o alvo que quem usa escolhe, e os passos o citam como ``param``.
    """

    id: Id
    name: str = Field(min_length=1)
    description: str = ""
    role: Literal["action", "host"] = "action"
    llm: bool = False
    param: Literal["npc", "character", "location"] | None = None
    steps: list[Step] = Field(min_length=1)

    @model_validator(mode="after")
    def _steps_within_the_cap(self) -> "Action":
        total = sum(
            1 + len(s.on_pass) + len(s.on_fail) if s.effect == "check" else 1 for s in self.steps
        )
        if total > MAX_ACTION_STEPS:
            raise ValueError(f"a ação tem {total} passos; o teto é {MAX_ACTION_STEPS}")
        return self
