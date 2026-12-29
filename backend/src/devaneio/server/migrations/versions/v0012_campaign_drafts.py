"""Os rascunhos de campanha do editor.

``campaign_id`` nulo = campanha nova. O ``UNIQUE`` deixa um rascunho por campanha e quantos se quiser de novas (no SQLite, um
nulo não é igual a outro).
"""

from alembic import op

revision = "0012"
down_revision = "0011"


def upgrade() -> None:
    """Leva o banco à versão 12."""
    op.execute(
        """
        CREATE TABLE campaign_drafts (
            id TEXT NOT NULL PRIMARY KEY,
            campaign_id TEXT UNIQUE,
            base_version TEXT,
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            errors INTEGER NOT NULL,
            revision INTEGER NOT NULL,
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        )
        """
    )
