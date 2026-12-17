"""A resposta da rota de saúde: só o fato de o servidor estar de pé, sem dado do servidor."""

from __future__ import annotations

from typing import Literal

from devaneio.schema import StrictModel


class HealthView(StrictModel):
    """O servidor atende e o banco abre."""

    status: Literal["ok"]
