"""A API da biblioteca de personagens: guardar uma cópia, editar, apagar e a proposta de encaixe numa mesa."""

from __future__ import annotations

from typing import Annotated

from pydantic import Field

from devaneio.engine import MAX_INVENTORY
from devaneio.schema import Id, StrictModel
from devaneio.schema.sheet import MAX_SHEET_FIELDS

from .requests import ItemText, PlayerName, SheetText


class LibraryCharacterView(StrictModel):
    """Um personagem da biblioteca (da própria conta; nada aqui é de outra pessoa)."""

    id: str
    name: str
    system_id: str
    attributes: dict[str, int]
    sheet: dict[str, str]
    inventory: list[str]
    origin_title: str
    updated_at: float


class SaveCharacterRequest(StrictModel):
    """Guardar na biblioteca um personagem da conta numa mesa."""

    table_id: str
    character_id: Id


class FitRequest(StrictModel):
    """Em que mesa a pessoa quer usar o personagem da biblioteca."""

    table_id: str


class LibraryEdit(StrictModel):
    """O que se edita numa cópia: nome, texto dos campos da ficha e inventário (atributos não mudam)."""

    name: PlayerName
    sheet: Annotated[dict[Id, SheetText], Field(max_length=MAX_SHEET_FIELDS)]
    inventory: Annotated[list[ItemText], Field(max_length=MAX_INVENTORY)]


class LibraryFit(StrictModel):
    """A proposta para o formulário de criação de uma mesa; ``attributes`` vazio quer dizer "fiquem os padrões"."""

    name: str
    attributes: dict[str, int]
    sheet: dict[str, str]
    inventory: list[str]
    left_out: list[str]
