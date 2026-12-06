"""Ficha parametrizável: os campos que o autor da campanha acrescenta ao personagem (classe, história, alcunha)."""

from typing import Annotated, Literal

from pydantic import Field, StringConstraints, model_validator

from .common import Id, StrictModel
from .resources import Visibility

MAX_SHEET_FIELDS = 12
MAX_FIELD_OPTIONS = 12
MAX_OPTION_LENGTH = 40
MAX_TEXT_LENGTH = 80
MAX_NOTE_LENGTH = 1000
MAX_KIT_ITEMS = 20

SheetKind = Literal["text", "note", "choice"]
SheetValue = Annotated[str, StringConstraints(max_length=MAX_NOTE_LENGTH)]

# O teto de cada tipo, que vale também quando o campo não declara o seu.
_CEILING: dict[str, int] = {"text": MAX_TEXT_LENGTH, "note": MAX_NOTE_LENGTH}


class SheetField(StrictModel):
    """Um campo da ficha que o jogador preenche: texto curto, texto longo ou uma escolha entre opções.

    ``max_length`` só existe em texto; vazio, vale o teto do tipo (``text_limit``). ``visible_to`` decide
    quem lê o valor, como nos recursos. Números não entram aqui: são atributos e recursos, que as regras usam.
    """

    id: Id
    name: str
    description: str = ""
    kind: SheetKind = "text"
    options: list[Annotated[str, StringConstraints(min_length=1, max_length=MAX_OPTION_LENGTH)]] = (
        Field(default=[], max_length=MAX_FIELD_OPTIONS)
    )
    max_length: int | None = Field(default=None, ge=1)
    visible_to: Visibility = "all"

    @model_validator(mode="after")
    def _coherent(self) -> "SheetField":
        if self.kind == "choice":
            if not self.options:
                raise ValueError("um campo de escolha precisa de opções")
            if len(set(self.options)) != len(self.options):
                raise ValueError("opção repetida")
            if self.max_length is not None:
                raise ValueError("max_length só vale em texto")
        else:
            if self.options:
                raise ValueError("opções só valem em campo de escolha")
            if self.max_length is not None and self.max_length > _CEILING[self.kind]:
                raise ValueError(f"max_length passa de {_CEILING[self.kind]} ({self.kind})")
        return self


def text_limit(field: SheetField) -> int | None:
    """O tamanho máximo do valor de um campo de texto; ``None`` numa escolha (o valor é uma das opções)."""
    if field.kind == "choice":
        return None
    return field.max_length or _CEILING[field.kind]
