"""As contas e as sessões delas.

A senha é o hash do scrypt (ou ``!``, trancada); o código de recuperação e o token de sessão só existem como sha256.
"""

from alembic import op

revision = "0006"
down_revision = "0005"


def upgrade() -> None:
    """Leva o banco à versão 6."""
    op.execute(
        """
        CREATE TABLE accounts (
            id TEXT NOT NULL PRIMARY KEY,
            handle TEXT NOT NULL,
            display_name TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            recovery_hash TEXT NOT NULL,
            created_at REAL NOT NULL
        )
        """
    )
    op.execute("CREATE UNIQUE INDEX ix_accounts_handle ON accounts (handle)")
    op.execute(
        """
        CREATE TABLE account_sessions (
            id TEXT NOT NULL PRIMARY KEY,
            account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
            token_hash TEXT NOT NULL,
            label TEXT NOT NULL,
            created_at REAL NOT NULL,
            last_seen_at REAL NOT NULL,
            revoked_at REAL
        )
        """
    )
    op.execute(
        "CREATE UNIQUE INDEX ix_account_sessions_token_hash ON account_sessions (token_hash)"
    )
    op.execute("CREATE INDEX ix_account_sessions_account_id ON account_sessions (account_id)")
