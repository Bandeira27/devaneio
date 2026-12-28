"""O sussurro no chat: ``to_player_id`` é o destinatário; nulo = mensagem para a mesa toda."""

from alembic import op

revision = "0005"
down_revision = "0004"


def upgrade() -> None:
    """Leva o banco à versão 5."""
    op.execute("ALTER TABLE chat_messages ADD COLUMN to_player_id TEXT")
