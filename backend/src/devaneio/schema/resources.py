"""Recursos: números com limites que personagens e NPCs carregam (estresse, mana, moedas)."""

from typing import Literal, Protocol

from pydantic import model_validator

from .common import AttrId, StrictModel

# Quem vê o valor: todos, só o dono (o jogador do personagem) e o anfitrião, ou só o anfitrião.
# Recurso de NPC não tem dono: ``owner`` ali vale como ``host``.
Visibility = Literal["all", "owner", "host"]


class Resource(StrictModel):
    """Um recurso declarado pelo sistema de regras ou pela campanha.

    O id divide o espaço de nomes com os atributos: uma fórmula usa ``STRESS`` como usa ``FOR``.
    O valor fica sempre em [``min``, ``max``]; ``default`` é o valor inicial.
    """

    id: AttrId
    name: str
    description: str = ""
    min: int = 0
    max: int
    default: int = 0
    visible_to: Visibility = "all"

    @model_validator(mode="after")
    def _default_within_range(self) -> "Resource":
        if not self.min <= self.default <= self.max:
            raise ValueError(f"default ({self.default}) fora do intervalo [{self.min}, {self.max}]")
        return self


class HasVisibility(Protocol):
    """O que tem um valor com quem o vê: um recurso ou um campo da ficha."""

    @property
    def visible_to(self) -> Visibility:
        """Quem vê o valor."""
        ...


def can_see(resource: HasVisibility, *, host: bool, owner: bool) -> bool:
    """Se quem olha vê o valor deste recurso ou campo da ficha.

    ``host`` é o anfitrião; ``owner``, o jogador do personagem que carrega o valor (de NPC,
    ninguém é dono). O LLM e o que vai a todos olham como quem não é nem um nem outro.
    """
    if resource.visible_to == "all":
        return True
    if resource.visible_to == "owner":
        return host or owner
    return host
