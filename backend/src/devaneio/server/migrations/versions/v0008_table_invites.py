"""O convite direto de uma conta para uma mesa."""

from alembic import op

revision = "0008"
down_revision = "0007"


def upgrade() -> None:
    """Leva o banco à versão 8."""
    op.execute(
        """
        CREATE TABLE table_invites (
            table_id TEXT NOT NULL REFERENCES tables (id) ON DELETE CASCADE,
            account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
            invited_by TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
            created_at REAL NOT NULL,
            PRIMARY KEY (table_id, account_id)
        )
        """
    )
    op.execute("CREATE INDEX ix_table_invites_account_id ON table_invites (account_id)")
