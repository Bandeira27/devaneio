"""Tipos e base compartilhados por todos os modelos do esquema."""

import re
from typing import Annotated

from pydantic import BaseModel, ConfigDict, StringConstraints

# Identificadores são slugs (minúsculas, dígitos, '_' e '-'): aparecem em templates, no LLM e em URLs.
ID_PATTERN = r"^[a-z0-9][a-z0-9_-]*$"
ID_REGEX = re.compile(ID_PATTERN)  # use com ``fullmatch``: ``$`` aceitaria um ``\n`` no fim
Id = Annotated[str, StringConstraints(pattern=ID_PATTERN)]
# Atributos e recursos em maiúsculas para não se confundirem com dados (``d6``) nas fórmulas. Os dois
# dividem o mesmo espaço de nomes: uma fórmula cita ``FOR`` ou ``STRESS`` do mesmo jeito.
AttrId = Annotated[str, StringConstraints(pattern=r"^[A-Z][A-Z0-9_]*$")]
# Um item é texto curto, sem espaço nas pontas (o inventário guarda o nome já aparado).
MAX_ITEM = 40
ItemName = Annotated[
    str, StringConstraints(min_length=1, max_length=MAX_ITEM, pattern=r"^\S(.*\S)?$")
]


class StrictModel(BaseModel):
    """Base de todos os modelos: campo desconhecido é erro, nunca dado ignorado."""

    model_config = ConfigDict(
        extra="forbid",
        # Em "serialization" (GameState) o cliente não vê os campos com default como opcionais.
        json_schema_serialization_defaults_required=True,
    )
