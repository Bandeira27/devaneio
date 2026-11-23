"""Atributos e recursos parciais (campanha ou jogador), completados e conferidos, e os valores das fórmulas."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Protocol

from devaneio.rules import RuleSystem
from devaneio.schema import Resource

from .errors import EngineError


class _Declared(Protocol):
    """Atributo ou recurso: o que uma ficha completa com o ``default`` e confere nos limites."""

    @property
    def id(self) -> str: ...
    @property
    def min(self) -> int: ...
    @property
    def max(self) -> int: ...
    @property
    def default(self) -> int: ...


def resolve_attributes(rules: RuleSystem, partial: Mapping[str, int], who: str) -> dict[str, int]:
    """Completa os atributos de um personagem com os padrões do sistema.

    Preenche ausentes com o default do sistema; chave desconhecida ou valor fora de [min, max] é
    ``EngineError`` com todos os problemas de uma vez.
    """
    return _resolve(rules.attributes, partial, who, "atributo '{}' não existe no sistema")


def resolve_resources(
    declared: Sequence[Resource], partial: Mapping[str, int], who: str
) -> dict[str, int]:
    """Todos os recursos declarados, com o valor dado ou o ``default`` do recurso.

    Recurso desconhecido ou valor fora de [min, max] é ``EngineError`` com todos os problemas.
    """
    return _resolve(declared, partial, who, "recurso '{}' não foi declarado")


def _resolve(
    declared: Sequence[_Declared], partial: Mapping[str, int], who: str, unknown: str
) -> dict[str, int]:
    by_id = {d.id: d for d in declared}
    errors = [unknown.format(k) for k in sorted(set(partial) - set(by_id))]
    for name, value in partial.items():
        item = by_id.get(name)
        if item is not None and not item.min <= value <= item.max:
            errors.append(f"{name} = {value} fora de [{item.min}, {item.max}]")
    if errors:
        raise EngineError(f"{who}: " + "; ".join(errors))
    return {d.id: partial.get(d.id, d.default) for d in declared}


def formula_values(attributes: Mapping[str, int], resources: Mapping[str, int]) -> dict[str, int]:
    """O que uma fórmula enxerga de alguém: atributos e recursos, no mesmo espaço de nomes.

    A carga garante que os ids não se repetem entre as duas listas.
    """
    return {**attributes, **resources}
