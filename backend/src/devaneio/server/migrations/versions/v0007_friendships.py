"""Os amigos com aceite."""

from alembic import op

revision = "0007"
down_revision = "0006"


def upgrade() -> None:
    """Leva o banco à versão 7."""
    op.execute(
        """
        CREATE TABLE friendships (
            requester_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
            addressee_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
            status TEXT NOT NULL,
            created_at REAL NOT NULL,
            PRIMARY KEY (requester_id, addressee_id)
        )
        """
    )
    op.execute("CREATE INDEX ix_friendships_addressee_id ON friendships (addressee_id)")
