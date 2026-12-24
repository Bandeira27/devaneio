"""Um erro de conferência da campanha, com o que o editor precisa para achá-lo sem ler a frase."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

IssueKind = Literal["general", "rule_cycle", "rule_ack_stale"]
ItemKind = Literal["beat", "fact", "npc", "resource", "rule"]


@dataclass(frozen=True)
class ItemRef:
    """Um item da campanha a que um erro ou aviso se refere: o tipo e o id."""

    kind: ItemKind
    id: str


@dataclass(frozen=True)
class Issue:
    """Um erro da campanha.

    ``path`` é o do campo (``locations.2.name``), ``rules.N`` ou o do efeito nela (``rules.N.do.M``) num erro de regra, ou vazio
    para "a campanha toda". ``kind`` diz de que tipo de erro se trata: ``rule_cycle`` (``rules`` são as regras da
    roda), ``rule_ack_stale`` (``rules`` é a regra que guarda a confirmação velha) ou ``general``. ``detail`` é a
    frase sem o começo que diz onde (a regra e o efeito); igual a ``message`` quando não há começo. ``about``
    são os itens a que o erro se refere (``game.subjects``), para o editor mostrá-lo junto de cada um.
    """

    path: str
    message: str
    kind: IssueKind = "general"
    rules: tuple[str, ...] = ()
    detail: str = ""
    about: tuple[ItemRef, ...] = ()

    def __post_init__(self) -> None:
        if not self.detail:
            object.__setattr__(self, "detail", self.message)
