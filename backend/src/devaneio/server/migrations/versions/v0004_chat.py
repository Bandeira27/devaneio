"""O chat da mesa: mensagens só do grupo, fora do estado da partida; somem com a mesa apagada."""

from alembic import op

revision = "0004"
down_revision = "0003"


def upgrade() -> None:
    """Leva o banco à versão 4."""
    op.execute(
        """
        CREATE TABLE chat_messages (
            table_id TEXT NOT NULL REFERENCES tables (id) ON DELETE CASCADE,
            seq INTEGER NOT NULL,
            player_id TEXT NOT NULL,
            name TEXT NOT NULL,
            role TEXT NOT NULL,
            text TEXT NOT NULL,
            created_at REAL NOT NULL,
            PRIMARY KEY (table_id, seq)
        )
        """
    )
