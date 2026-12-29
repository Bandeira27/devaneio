"""O jogador mexe na própria ficha: o texto dos campos da campanha e o inventário.

Diferente de ``inventory`` (que as regras do autor usam e que gera ``item_gained``/``item_lost``), aqui o evento é
``character_edited``: nenhuma regra do autor reage a ele, então guardar e largar um item em laço não aciona efeito
nenhum. O evento é genérico (sem o valor e sem o campo): o log vai a todos e o campo pode ser privado.
"""

from __future__ import annotations

import re
import unicodedata
from collections import Counter
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass

from devaneio.rules import RuleSystem
from devaneio.schema import Campaign, Character, Event, GameState, text_limit
from devaneio.schema.common import MAX_ITEM

from .errors import EngineError

MAX_INVENTORY = 30

_ITEM = re.compile(r"\S(.*\S)?")


@dataclass(frozen=True)
class EditResult:
    """O estado depois da edição e o texto do evento; sem mudança, o mesmo estado e o texto vazio."""

    state: GameState
    text: str


def edit_sheet(
    state: GameState,
    campaign: Campaign,
    *,
    character_id: str,
    values: Mapping[str, str],
    allowed: Collection[str],
) -> EditResult:
    """Põe o texto dos campos citados na ficha do personagem; vazio limpa o campo.

    Só os campos de ``allowed`` (os que quem escreve pode ver) valem; os outros são recusados como se não existissem,
    para a recusa não revelar um campo escondido. Todos os problemas saem juntos em ``EngineError``.
    """
    character = _character(state, character_id)
    fields = {f.id: f for f in campaign.sheet if f.id in allowed}
    errors: list[str] = []
    for key, value in values.items():
        field = fields.get(key)
        if field is None:
            errors.append(f"o campo '{key}' não existe na ficha")
        elif field.kind == "choice":
            if value != "" and value not in field.options:
                errors.append(f"'{key}': escolha uma das opções ({', '.join(field.options)})")
        elif field.kind == "text" and "\n" in value:
            errors.append(f"'{key}': texto curto não tem quebra de linha")
        elif len(value) > (limit := text_limit(field) or 0):
            errors.append(f"'{key}': passa de {limit} caracteres")
    if errors:
        raise EngineError(f"{character.name}: " + "; ".join(errors))
    merged = {**character.sheet, **values}
    merged = {key: value for key, value in merged.items() if value != ""}
    if merged == character.sheet:
        return EditResult(state, "")
    text = f"{character.name} atualizou a ficha."
    return EditResult(_with(state, character_id, text, {"sheet": merged}), text)


def edit_inventory(
    state: GameState, rules: RuleSystem, *, character_id: str, items: Sequence[str]
) -> EditResult:
    """Troca o inventário do personagem pela lista dada.

    Cada item é texto curto e aparado, e a lista tem um teto. Item novo que seja arma do sistema (pelo id ou pelo nome,
    sem acento nem caixa) é recusado: a arma vem do kit, do anfitrião ou de uma regra; quem já a tem pode guardá-la,
    reordená-la ou largá-la.
    """
    character = _character(state, character_id)
    errors: list[str] = []
    if len(items) > MAX_INVENTORY:
        errors.append(f"o inventário aceita até {MAX_INVENTORY} itens")
    errors += [
        f"item '{item}' inválido: texto de 1 a {MAX_ITEM} caracteres, sem espaço nas pontas"
        for item in items
        if not 1 <= len(item) <= MAX_ITEM or _ITEM.fullmatch(item) is None
    ]
    names = {fold_text(w.id) for w in rules.weapons} | {fold_text(w.name) for w in rules.weapons}
    added = Counter(items) - Counter(character.inventory)
    errors += [
        f"'{item}' é uma arma do sistema; ela vem do kit, do anfitrião ou de uma regra"
        for item in added
        if fold_text(item) in names
    ]
    if errors:
        raise EngineError(f"{character.name}: " + "; ".join(errors))
    if list(items) == character.inventory:
        return EditResult(state, "")
    text = f"{character.name} reorganizou o inventário."
    return EditResult(_with(state, character_id, text, {"inventory": list(items)}), text)


def _character(state: GameState, character_id: str) -> Character:
    character = state.characters.get(character_id)
    if character is None:
        raise EngineError(f"personagem '{character_id}' não existe")
    return character


def _with(state: GameState, character_id: str, text: str, changes: dict[str, object]) -> GameState:
    new_state = state.model_copy(deep=True)
    character = new_state.characters[character_id]
    new_state.characters[character_id] = character.model_copy(update=changes)
    new_state.events.append(
        Event(
            turn=state.turn,
            kind="character_edited",
            text=text,
            data={"character_id": character_id},
        )
    )
    return new_state


def fold_text(text: str) -> str:
    """O texto sem acento nem caixa e com os separadores iguais: `Arco Longo`, `arco_longo` e `ÁRCO-longo` se encontram."""
    plain = "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c))
    return re.sub(r"[\s_-]+", "-", plain.casefold().strip())
