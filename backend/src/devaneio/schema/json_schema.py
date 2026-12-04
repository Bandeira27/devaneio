"""Ajuste do gerador de JSON Schema compartilhado pelo contrato e pelo documento OpenAPI."""

from __future__ import annotations

from pydantic.json_schema import GenerateJsonSchema


class NoFieldTitles(GenerateJsonSchema):
    """Remove os títulos de campo do esquema gerado.

    Sem ``title`` por campo, o gerador de tipos TS transformaria cada um em um alias ruidoso
    (``Id1``, ``Turn2``).
    Títulos de modelo (Character, Fact...) continuam.
    """

    def field_title_should_be_set(self, schema: object) -> bool:  # noqa: ARG002 — assinatura herdada de GenerateJsonSchema
        """Nunca: nenhum campo leva ``title``."""
        return False
