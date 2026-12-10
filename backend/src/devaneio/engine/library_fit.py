"""O encaixe de um personagem da biblioteca da conta numa mesa (função pura, sem criar nada).

A biblioteca guarda um instantâneo do que a pessoa escolheu. Cada campanha tem a sua ficha e cada sistema os seus
atributos, então nem tudo cabe: aqui se separa o que vai preencher o formulário de criação do que fica de fora, com o
motivo em português. Nunca converte entre sistemas: atributo de outro sistema não vale nada neste.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

from devaneio.rules import RuleSystem
from devaneio.schema import Campaign, can_see, text_limit

from .character_edit import MAX_INVENTORY, fold_text


@dataclass(frozen=True)
class SavedCharacter:
    """O que a biblioteca guarda de um personagem (sem vida, recursos nem kit: a campanha de destino os calcula)."""

    name: str
    system_id: str
    attributes: Mapping[str, int]
    sheet: Mapping[str, str]
    inventory: Sequence[str]


@dataclass(frozen=True)
class Fit:
    """A proposta para o formulário de criação. ``attributes`` vazio quer dizer "fiquem os padrões"."""

    name: str
    attributes: dict[str, int]
    sheet: dict[str, str]
    inventory: list[str]
    left_out: list[str] = field(default_factory=list)


def fit_saved_character(
    saved: SavedCharacter, rules: RuleSystem, campaign: Campaign, *, host: bool
) -> Fit:
    """O que do personagem guardado cabe nesta mesa; ``host`` diz quais campos da ficha quem pede enxerga."""
    left_out: list[str] = []
    attributes = _attributes(saved, rules, left_out)
    sheet = _sheet(saved, campaign, host, left_out)
    inventory = _inventory(saved, rules, left_out)
    return Fit(saved.name, attributes, sheet, inventory, left_out)


def _attributes(saved: SavedCharacter, rules: RuleSystem, left_out: list[str]) -> dict[str, int]:
    if not saved.attributes:
        return {}
    if saved.system_id != rules.id:
        left_out.append("Os atributos não foram copiados: a mesa usa outro sistema de regras.")
        return {}
    known = {a.id: a for a in rules.attributes}
    fits = set(saved.attributes) == set(known) and all(
        known[key].min <= value <= known[key].max for key, value in saved.attributes.items()
    )
    if not fits:
        left_out.append("Os atributos não foram copiados: não cabem nos limites desta mesa.")
        return {}
    return dict(saved.attributes)


def _sheet(
    saved: SavedCharacter, campaign: Campaign, host: bool, left_out: list[str]
) -> dict[str, str]:
    fields = {f.id: f for f in campaign.sheet if can_see(f, host=host, owner=True)}
    carried: dict[str, str] = {}
    for key, value in saved.sheet.items():
        spec = fields.get(key)
        if spec is None:
            left_out.append(f"O campo '{key}' da ficha não existe nesta campanha.")
        elif spec.kind == "choice" and value not in spec.options:
            left_out.append(f"{spec.name}: '{value}' não é uma das opções desta campanha.")
        elif (
            spec.kind != "choice" and (limit := text_limit(spec)) is not None and len(value) > limit
        ):
            left_out.append(f"{spec.name}: o texto passa de {limit} caracteres nesta campanha.")
        else:
            carried[key] = value
    return carried


def _inventory(saved: SavedCharacter, rules: RuleSystem, left_out: list[str]) -> list[str]:
    weapons = {fold_text(w.id) for w in rules.weapons} | {fold_text(w.name) for w in rules.weapons}
    kept: list[str] = []
    for item in saved.inventory:
        if fold_text(item) in weapons:
            left_out.append(
                f"'{item}' é uma arma do sistema: ela vem do kit, do anfitrião ou de uma regra."
            )
        else:
            kept.append(item)
    if len(kept) > MAX_INVENTORY:
        left_out.append(
            f"O inventário aceita até {MAX_INVENTORY} itens; os outros ficaram de fora."
        )
        kept = kept[:MAX_INVENTORY]
    return kept
