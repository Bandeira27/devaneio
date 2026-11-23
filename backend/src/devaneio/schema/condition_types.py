"""Condições declarativas de marcos e fatos: os tipos, os combinadores e os comparadores de recurso.

Separadas da campanha porque as regras (``rule``) também as usam, e a campanha usa as regras.
"""

from typing import Annotated, Literal

from pydantic import Field, model_validator

from .common import AttrId, Id, StrictModel

# Condições declarativas avaliadas pelo diretor; todas as de uma lista precisam valer. ``any``, ``all``
# e ``not`` combinam outras, aninhadas até MAX_CONDITION_DEPTH níveis (conferido na carga).
MAX_CONDITION_DEPTH = 16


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


# De quem é o recurso que a condição olha. Um marco ou fato não tem quem causou o evento: olha algum
# personagem, todos eles (e só vale com ao menos um) ou um NPC citado pelo id.
ResourceHolder = Literal["any_character", "every_character", "npc"]


class ResourceBound(StrictModel):
    """O que os comparadores de recurso têm em comum: qual recurso, o limite e o NPC olhado.

    O ``who`` fica em cada comparador, porque o de regra aceita também ``actor``; esta base confere
    que ``npc_id`` vem junto com ``who = npc``, e só com ele.
    """

    npc_id: Id | None = Field(default=None, description="só com who = npc: o NPC olhado")
    resource: AttrId
    value: int

    @model_validator(mode="after")
    def _npc_only_with_npc(self) -> "ResourceBound":
        if (getattr(self, "who", None) == "npc") != (self.npc_id is not None):
            raise ValueError("npc_id vai junto com who = npc, e só com ele")
        return self


class ResourceAtLeast(ResourceBound):
    """Vale quando o recurso de quem ``who`` aponta está em ``value`` ou acima."""

    kind: Literal["resource_at_least"]
    who: ResourceHolder


class ResourceAtMost(ResourceBound):
    """Vale quando o recurso de quem ``who`` aponta está em ``value`` ou abaixo."""

    kind: Literal["resource_at_most"]
    who: ResourceHolder


class AnyOf(StrictModel):
    """Vale quando ao menos uma das condições vale."""

    kind: Literal["any"]
    of: list["Condition"] = Field(min_length=1)


class AllOf(StrictModel):
    """Vale quando todas as condições valem (como a lista, para usar dentro de ``any`` e ``not``)."""

    kind: Literal["all"]
    of: list["Condition"] = Field(min_length=1)


class Not(StrictModel):
    """Vale quando a condição não vale."""

    kind: Literal["not"]
    condition: "Condition"


Condition = Annotated[
    AtLocation
    | NpcDown
    | BeatDone
    | TurnAtLeast
    | CheckPassed
    | ResourceAtLeast
    | ResourceAtMost
    | AnyOf
    | AllOf
    | Not,
    Field(discriminator="kind"),
]
for _combinator in (AnyOf, AllOf, Not):
    _combinator.model_rebuild()
