"""Mesa arquivada: sai da lista, do jogo e do limite, mas o estado e o log ficam e dá para restaurá-la.

``archived_at`` nulo = mesa ativa; o valor é quando foi arquivada.
"""

from alembic import op

revision = "0003"
down_revision = "0002"


def upgrade() -> None:
    """Leva o banco à versão 3."""
    op.execute("ALTER TABLE tables ADD COLUMN archived_at REAL")
