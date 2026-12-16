"""Migrações do banco, numeradas e em ordem, versionadas por ``PRAGMA user_version``.

Cada migração é SQL explícito (``create_all`` derivaria dos modelos de hoje e deixaria de reproduzir o
passado) e roda **inteira numa só transação** ``BEGIN IMMEDIATE``, junto com o novo ``user_version``: se
algo falha no meio, DDL e versão voltam juntos e a próxima subida tenta de novo. Só roda o que a versão
atual ainda não tem. Antes de migrar um banco que já tem dados, sai uma cópia consistente ao lado.

Alembic só entra com justificativa (``docs/desenho-banco.md``, "Quando adotar Alembic").
"""

from __future__ import annotations

from sqlalchemy import text
from sqlalchemy.orm import Session

from .database import Database
from .errors import DatabaseError

# A posição na lista é a versão: a primeira leva o banco de 0 a 1. Nunca editar uma já publicada.
MIGRATIONS: tuple[tuple[str, ...], ...] = (
    (
        """
        CREATE TABLE settings (
            key TEXT NOT NULL PRIMARY KEY,
            value TEXT NOT NULL
        )
        """,
    ),
    (
        # As mesas. `state` e `meta` são JSON (o GameState com os eventos dentro, e a TableMeta com os jogadores e os
        # hashes de token e de convite); `content` guarda as impressões digitais de regras e narração. `campaign_path`
        # é relativo à pasta de campanhas.
        """
        CREATE TABLE tables (
            id TEXT NOT NULL PRIMARY KEY,
            campaign_path TEXT NOT NULL,
            state TEXT NOT NULL,
            meta TEXT NOT NULL,
            content TEXT,
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        )
        """,
        "CREATE INDEX ix_tables_campaign_path ON tables (campaign_path)",
    ),
    (
        # Mesa arquivada: sai de tudo (lista, jogo, limite de mesas, trava da campanha), mas o estado e o log ficam e
        # dá para restaurá-la. Nulo = mesa ativa; o valor é quando foi arquivada.
        "ALTER TABLE tables ADD COLUMN archived_at REAL",
    ),
    (
        # O chat da mesa: mensagens só do grupo, fora do estado da partida. `seq` é por mesa; somem com a mesa apagada.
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
        """,
    ),
    (
        # Sussurro: o destinatário (id do jogador). Nulo = mensagem para a mesa toda.
        "ALTER TABLE chat_messages ADD COLUMN to_player_id TEXT",
    ),
    (
        # As contas e as sessões delas. A senha é o hash do scrypt (ou `!`, trancada); o código de recuperação e o token
        # de sessão só existem como sha256. `handle` é único; a sessão some com a conta.
        """
        CREATE TABLE accounts (
            id TEXT NOT NULL PRIMARY KEY,
            handle TEXT NOT NULL,
            display_name TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            recovery_hash TEXT NOT NULL,
            created_at REAL NOT NULL
        )
        """,
        "CREATE UNIQUE INDEX ix_accounts_handle ON accounts (handle)",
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
        """,
        "CREATE UNIQUE INDEX ix_account_sessions_token_hash ON account_sessions (token_hash)",
        "CREATE INDEX ix_account_sessions_account_id ON account_sessions (account_id)",
    ),
    # 7: amigos com aceite (fatia 3 das contas)
    (
        """
        CREATE TABLE friendships (
            requester_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
            addressee_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
            status TEXT NOT NULL,
            created_at REAL NOT NULL,
            PRIMARY KEY (requester_id, addressee_id)
        )
        """,
        "CREATE INDEX ix_friendships_addressee_id ON friendships (addressee_id)",
    ),
    # 8: convite direto para a mesa (fatia 3b das contas)
    (
        """
        CREATE TABLE table_invites (
            table_id TEXT NOT NULL REFERENCES tables (id) ON DELETE CASCADE,
            account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
            invited_by TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
            created_at REAL NOT NULL,
            PRIMARY KEY (table_id, account_id)
        )
        """,
        "CREATE INDEX ix_table_invites_account_id ON table_invites (account_id)",
    ),
    # 9: biblioteca de personagens da conta (fatia 4 das contas)
    (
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
        """,
        "CREATE INDEX ix_library_characters_account_id ON library_characters (account_id)",
    ),
    (
        # Os convites de cadastro (só o dono do servidor os gera): o código só existe como sha256, vale uma vez e
        # vence. `used_at` nulo = ainda não usado.
        """
        CREATE TABLE signup_invites (
            id TEXT NOT NULL PRIMARY KEY,
            code_hash TEXT NOT NULL UNIQUE,
            created_at REAL NOT NULL,
            expires_at REAL NOT NULL,
            used_at REAL
        )
        """,
    ),
)
LATEST = len(MIGRATIONS)


def schema_version(db: Database) -> int:
    """A versão do esquema gravada no arquivo (0 = banco novo)."""

    def read(session: Session) -> int:
        return int(session.execute(text("PRAGMA user_version")).scalar_one())

    return db.read(read)


def migrate(db: Database) -> int:
    """Leva o banco à última versão e devolve a versão final.

    ``DatabaseError`` se o arquivo é de uma versão mais nova que este código, ou se tem tabelas mas
    nenhuma versão (não é um banco do Devaneio).
    """
    current = schema_version(db)
    if current > LATEST:
        raise DatabaseError(
            f"o banco é de uma versão mais nova (esquema {current}; este servidor entende até {LATEST})"
        )
    if current == 0 and _has_tables(db):
        raise DatabaseError("o arquivo do banco tem tabelas, mas não é um banco do Devaneio")
    if current == LATEST:
        return current
    if current > 0:
        db.backup_to(db.path.with_name(f"{db.path.name}.pre-v{current}.bak"))
    for version in range(current + 1, LATEST + 1):
        statements = MIGRATIONS[version - 1]

        def apply(
            session: Session, statements: tuple[str, ...] = statements, version: int = version
        ) -> None:
            for statement in statements:
                session.execute(text(statement))
            session.execute(text(f"PRAGMA user_version = {int(version)}"))

        db.write(apply)
    return LATEST


def _has_tables(db: Database) -> bool:
    def count(session: Session) -> int:
        return int(
            session.execute(
                text("SELECT count(*) FROM sqlite_master WHERE type = 'table'")
            ).scalar_one()
        )

    return db.read(count) > 0
