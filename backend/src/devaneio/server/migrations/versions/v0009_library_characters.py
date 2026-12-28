"""A biblioteca de personagens da conta."""

from alembic import op

revision = "0009"
down_revision = "0008"


def upgrade() -> None:
    """Leva o banco à versão 9."""
    op.execute(
        """
        CREATE TABLE library_characters (
            id TEXT NOT NULL PRIMARY KEY,
            account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            system_id TEXT NOT NULL,
            attributes TEXT NOT NULL,
            sheet TEXT NOT NULL,
            inventory TEXT NOT NULL,
            origin_title TEXT NOT NULL,
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        )
        """
    )
    op.execute("CREATE INDEX ix_library_characters_account_id ON library_characters (account_id)")
