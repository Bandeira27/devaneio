"""As mesas de uma conta: o que ela vê, no servidor, das mesas em que tem assento (a fatia 2 das contas).

Quem lê é a conta, pelo ``account_id`` de uma sessão válida; o assento vem do ``meta`` da mesa (``Player.account_id``).
Nada aqui devolve token, convite nem dado de outro jogador.
"""

from __future__ import annotations

from pydantic import ValidationError

from devaneio.game import TableMeta

from .catalog import Catalog
from .models import CampaignSummary, MyTable
from .storage import Storage


def titles_by_path(catalog: Catalog) -> dict[str, CampaignSummary]:
    """As campanhas do catálogo pelo caminho com que as mesas as guardam."""
    return {
        catalog.relative(path): summary
        for summary in catalog.summaries()
        if (path := catalog.path(summary.id)) is not None
    }


class MyTables:
    """A lista "minhas mesas" de uma conta."""

    def __init__(self, catalog: Catalog, storage: Storage) -> None:
        self._catalog = catalog
        self._storage = storage

    def of(self, account_id: str) -> list[MyTable]:
        """As mesas ativas em que a conta tem assento, a mais recente primeiro. Mesa ilegível fica de fora."""
        by_path = titles_by_path(self._catalog)
        found: list[MyTable] = []
        for record in self._storage.maybe_seated(account_id):
            try:
                meta = TableMeta.model_validate_json(record.meta)
            except ValidationError:
                continue
            campaign = by_path.get(record.campaign_path)
            for player_id, player in meta.players.items():
                if player.account_id != account_id:  # o filtro do banco é só uma pré-seleção
                    continue
                found.append(
                    MyTable(
                        table_id=record.table_id,
                        campaign_id=None if campaign is None else campaign.id,
                        title=campaign.title if campaign is not None else "Campanha removida",
                        role=player.role,
                        player_id=player_id,
                        player_name=player.name,
                        phase=meta.phase,
                        ending=meta.ending,
                        updated_at=record.updated_at,
                    )
                )
        # Mais recente primeiro; o id da mesa desempata, para a ordem nunca depender do acaso.
        return sorted(found, key=lambda mine: (-mine.updated_at, mine.table_id, mine.player_id))
