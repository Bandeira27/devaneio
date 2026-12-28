"""As configurações da máquina: chave e valor em texto."""

from alembic import op

revision = "0001"
down_revision = None


def upgrade() -> None:
    """Leva o banco à versão 1."""
    op.execute(
        """
        CREATE TABLE settings (
            key TEXT NOT NULL PRIMARY KEY,
            value TEXT NOT NULL
        )
        """
    )
