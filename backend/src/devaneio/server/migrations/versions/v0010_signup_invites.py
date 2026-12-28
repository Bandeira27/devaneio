"""Os convites de cadastro, que só o dono do servidor gera.

O código só existe como sha256, vale uma vez e vence. ``used_at`` nulo = ainda não usado.
"""

from alembic import op

revision = "0010"
down_revision = "0009"


def upgrade() -> None:
    """Leva o banco à versão 10."""
    op.execute(
        """
        CREATE TABLE signup_invites (
            id TEXT NOT NULL PRIMARY KEY,
            code_hash TEXT NOT NULL UNIQUE,
            created_at REAL NOT NULL,
            expires_at REAL NOT NULL,
            used_at REAL
        )
        """
    )
