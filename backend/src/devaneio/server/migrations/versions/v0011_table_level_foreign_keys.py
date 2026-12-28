"""As chaves estrangeiras declaradas na tabela, e não na coluna; os dados e as regras são os mesmos.

O SQLAlchemy não lê o ``ON DELETE CASCADE`` escrito na coluna. Sem isto, todo rascunho de migração acusaria mudança nestas
tabelas, e uma migração que recriasse uma delas perderia a cascata.
"""

from alembic import op

revision = "0011"
down_revision = "0010"

_TABLES = {
    "chat_messages": """
        table_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        player_id TEXT NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at REAL NOT NULL,
        to_player_id TEXT,
        PRIMARY KEY (table_id, seq),
        FOREIGN KEY (table_id) REFERENCES tables (id) ON DELETE CASCADE
    """,
    "account_sessions": """
        id TEXT NOT NULL PRIMARY KEY,
        account_id TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        label TEXT NOT NULL,
        created_at REAL NOT NULL,
        last_seen_at REAL NOT NULL,
        revoked_at REAL,
        FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
    """,
    "friendships": """
        requester_id TEXT NOT NULL,
        addressee_id TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at REAL NOT NULL,
        PRIMARY KEY (requester_id, addressee_id),
        FOREIGN KEY (requester_id) REFERENCES accounts (id) ON DELETE CASCADE,
        FOREIGN KEY (addressee_id) REFERENCES accounts (id) ON DELETE CASCADE
    """,
    "table_invites": """
        table_id TEXT NOT NULL,
        account_id TEXT NOT NULL,
        invited_by TEXT NOT NULL,
        created_at REAL NOT NULL,
        PRIMARY KEY (table_id, account_id),
        FOREIGN KEY (table_id) REFERENCES tables (id) ON DELETE CASCADE,
        FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE,
        FOREIGN KEY (invited_by) REFERENCES accounts (id) ON DELETE CASCADE
    """,
    "library_characters": """
        id TEXT NOT NULL PRIMARY KEY,
        account_id TEXT NOT NULL,
        name TEXT NOT NULL,
        system_id TEXT NOT NULL,
        attributes TEXT NOT NULL,
        sheet TEXT NOT NULL,
        inventory TEXT NOT NULL,
        origin_title TEXT NOT NULL,
        created_at REAL NOT NULL,
        updated_at REAL NOT NULL,
        FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
    """,
}
_COLUMNS = {
    "chat_messages": "table_id, seq, player_id, name, role, text, created_at, to_player_id",
    "account_sessions": "id, account_id, token_hash, label, created_at, last_seen_at, revoked_at",
    "friendships": "requester_id, addressee_id, status, created_at",
    "table_invites": "table_id, account_id, invited_by, created_at",
    "library_characters": "id, account_id, name, system_id, attributes, sheet, inventory, origin_title, created_at, updated_at",
}
# Os índices caem com a tabela antiga.
_INDEXES = (
    "CREATE UNIQUE INDEX ix_account_sessions_token_hash ON account_sessions (token_hash)",
    "CREATE INDEX ix_account_sessions_account_id ON account_sessions (account_id)",
    "CREATE INDEX ix_friendships_addressee_id ON friendships (addressee_id)",
    "CREATE INDEX ix_table_invites_account_id ON table_invites (account_id)",
    "CREATE INDEX ix_library_characters_account_id ON library_characters (account_id)",
)


def upgrade() -> None:
    """Leva o banco à versão 11."""
    for name, definition in _TABLES.items():
        columns = _COLUMNS[name]
        op.execute(f"CREATE TABLE new_{name} ({definition})")
        op.execute(
            f"INSERT INTO new_{name} ({columns}) SELECT {columns} FROM {name}"  # noqa: S608 — nomes fixos, deste arquivo
        )
        op.execute(f"DROP TABLE {name}")
        op.execute(f"ALTER TABLE new_{name} RENAME TO {name}")
    for index in _INDEXES:
        op.execute(index)
