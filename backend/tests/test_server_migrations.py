"""Migrações: ordem, uma transação por migração, recusas, dados preservados e nenhuma deriva em relação ao ORM."""

import shutil
import sqlite3
import stat

import pytest
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from sqlalchemy import Column, Table, Text, event, inspect, text

from devaneio.server.database import DB_NAME, Database
from devaneio.server.errors import DatabaseError
from devaneio.server.files import prepare_data_dir
from devaneio.server.migrations import LATEST, VERSIONS, migrate, schema_version
from devaneio.server.migrations.__main__ import draft
from devaneio.server.orm import Base


@pytest.fixture
def versions(tmp_path):
    """Uma cópia da pasta de migrações, para o teste acrescentar ou tirar."""
    copy = tmp_path / "versions"
    shutil.copytree(VERSIONS, copy, ignore=shutil.ignore_patterns("__pycache__"))
    return copy


def add_migration(versions, body):
    """Mais uma migração depois da última; devolve a versão dela."""
    number = LATEST + 1
    (versions / f"v{number:04d}_teste.py").write_text(
        f'''from alembic import op
import sqlalchemy as sa

revision = "{number:04d}"
down_revision = "{LATEST:04d}"


def upgrade():
    {body}
''',
        encoding="utf-8",
    )
    return number


def keep_until(versions, number):
    """Tira da pasta as migrações depois de ``number``."""
    for path in versions.glob("v*.py"):
        if int(path.name[1:5]) > number:
            path.unlink()


def run(db, *statements):
    db.write(lambda s: [s.execute(text(statement)) for statement in statements])


def rows(db, query):
    return db.read(lambda s: [tuple(row) for row in s.execute(text(query))])


A_TABLE = (
    "INSERT INTO tables (id, campaign_path, state, meta, created_at, updated_at) "
    "VALUES ('t', 'c', '{}', '{}', 1, 1)"
)
A_MESSAGE = (
    "INSERT INTO chat_messages (table_id, seq, player_id, name, role, text, created_at) "
    "VALUES ('t', 1, 'p', 'Ana', 'host', 'oi', 1)"
)


@pytest.fixture
def folder(tmp_path):
    return prepare_data_dir(tmp_path / "d")


def test_new_database_goes_to_the_latest_version(folder):
    db = Database(folder / DB_NAME)
    assert schema_version(db) == 0
    assert migrate(db) == LATEST
    assert schema_version(db) == LATEST
    db.close()


def test_migrating_twice_changes_nothing_and_makes_no_backup(folder):
    db = Database(folder / DB_NAME)
    migrate(db)
    assert migrate(db) == LATEST
    assert list(folder.glob("*.bak")) == []
    db.close()


def test_database_from_a_newer_version_is_refused(folder):
    db = Database(folder / DB_NAME)
    migrate(db)
    db.write(lambda s: s.execute(text(f"PRAGMA user_version = {LATEST + 5}")))
    with pytest.raises(DatabaseError, match="mais nova"):
        migrate(db)
    db.close()


def test_a_file_with_foreign_tables_is_refused(folder):
    raw = sqlite3.connect(folder / DB_NAME)
    raw.execute("CREATE TABLE outra_coisa (x)")
    raw.commit()
    raw.close()
    db = Database(folder / DB_NAME)
    with pytest.raises(DatabaseError, match="não é um banco do Devaneio"):
        migrate(db)
    db.close()


def test_failure_in_the_middle_rolls_back_ddl_and_version(folder, versions):
    db = Database(folder / DB_NAME)
    migrate(db)
    add_migration(
        versions,
        "op.execute('CREATE TABLE nova (x INTEGER)'); op.execute('INSERT INTO inexistente VALUES (1)')",
    )
    with pytest.raises(Exception, match="inexistente"):
        migrate(db, versions=versions)
    assert schema_version(db) == LATEST  # a versão não avançou
    assert rows(db, "SELECT version_num FROM alembic_version") == [(f"{LATEST:04d}",)]
    tables = db.read(lambda s: inspect(s.connection()).get_table_names())
    assert "nova" not in tables  # nem o DDL que rodou antes do erro
    db.close()


def test_pending_migration_runs_once_and_leaves_a_private_backup(folder, versions):
    db = Database(folder / DB_NAME)
    migrate(db)
    run(db, "INSERT INTO settings VALUES ('k', 'v')")
    following = add_migration(versions, "op.execute('CREATE TABLE nova (x INTEGER)')")
    assert migrate(db, versions=versions) == following
    assert migrate(db, versions=versions) == following  # sem repetir
    assert schema_version(db) == following  # um servidor antigo lê isto e recusa o banco
    backup = folder / f"{DB_NAME}.pre-v{LATEST}.bak"
    assert backup.exists()
    copy = sqlite3.connect(backup)
    assert copy.execute("SELECT value FROM settings WHERE key = 'k'").fetchone() == ("v",)
    assert copy.execute("SELECT name FROM sqlite_master WHERE name = 'nova'").fetchone() is None
    copy.close()
    assert stat.S_IMODE(backup.stat().st_mode) == 0o600
    db.close()


# Uma linha por tabela, com um valor diferente em cada coluna, e a versão em que a tabela nasceu.
SAMPLES = (
    (1, "INSERT INTO settings (key, value) VALUES ('chave', 'valor')"),
    (
        2,
        "INSERT INTO tables (id, campaign_path, state, meta, content, created_at, updated_at) "
        "VALUES ('mesa', 'caminho', '{\"s\"}', '{\"m\"}', 'conteudo', 1.5, 2.5)",
    ),
    (
        4,
        "INSERT INTO chat_messages (table_id, seq, player_id, name, role, text, created_at) "
        "VALUES ('mesa', 7, 'jogador', 'Ána', 'host', 'linha 1\nlinha 2', 3.5)",
    ),
    (
        6,
        "INSERT INTO accounts (id, handle, display_name, password_hash, recovery_hash, created_at) "
        "VALUES ('conta-1', 'ana', 'Ana', 'senha-1', 'rec-1', 4.5), ('conta-2', 'bia', 'Bia', 'senha-2', 'rec-2', 5.5)",
    ),
    (
        6,
        "INSERT INTO account_sessions (id, account_id, token_hash, label, created_at, last_seen_at, revoked_at) "
        "VALUES ('sessao', 'conta-1', 'token', 'Firefox', 6.5, 7.5, NULL)",
    ),
    (
        7,
        "INSERT INTO friendships (requester_id, addressee_id, status, created_at) "
        "VALUES ('conta-1', 'conta-2', 'accepted', 8.5)",
    ),
    (
        8,
        "INSERT INTO table_invites (table_id, account_id, invited_by, created_at) "
        "VALUES ('mesa', 'conta-2', 'conta-1', 9.5)",
    ),
    (
        9,
        "INSERT INTO library_characters (id, account_id, name, system_id, attributes, sheet, inventory, "
        "origin_title, created_at, updated_at) "
        "VALUES ('ficha', 'conta-1', 'Kael', 'padrao', '{1}', '{2}', '{3}', 'Origem', 10.5, 11.5)",
    ),
    (
        10,
        "INSERT INTO signup_invites (id, code_hash, created_at, expires_at, used_at) "
        "VALUES ('convite', 'codigo', 12.5, 13.5, NULL)",
    ),
    (
        12,
        "INSERT INTO campaign_drafts (id, campaign_id, base_version, title, content, errors, revision, "
        "created_at, updated_at) VALUES ('rascunho', 'vale', 'v1', 'Vale', '{}', 2, 3, 14.5, 15.5)",
    ),
)


def contents(db):
    """Cada linha do banco como ``coluna: valor``, por tabela; coluna nula fica de fora."""

    def read(session):
        names = inspect(session.connection()).get_table_names()
        return {
            name: [
                {column: value for column, value in row._mapping.items() if value is not None}
                for row in session.execute(text(f'SELECT * FROM "{name}"'))  # noqa: S608 — nome lido do próprio esquema
            ]
            for name in names
            if name != "alembic_version"
        }

    return {name: found for name, found in db.read(read).items() if found}


@pytest.mark.parametrize("start", range(1, LATEST))
def test_a_database_from_before_alembic_reaches_the_latest_with_its_data(folder, versions, start):
    keep_until(versions, start)
    db = Database(folder / DB_NAME)
    migrate(db, versions=versions)
    run(db, "DROP TABLE alembic_version", *[sql for since, sql in SAMPLES if since <= start])
    before = contents(db)
    assert before

    assert migrate(db) == LATEST

    assert contents(db) == before
    assert rows(db, "SELECT version_num FROM alembic_version") == [(f"{LATEST:04d}",)]
    db.close()


def test_every_table_has_a_sample_row(folder):
    # Tabela nova: acrescente uma linha em ``SAMPLES``, para as próximas migrações serem provadas com ela.
    db = Database(folder / DB_NAME)
    migrate(db)
    run(db, *[sql for _, sql in SAMPLES])
    assert set(contents(db)) == set(Base.metadata.tables)
    db.close()


def test_a_reference_broken_long_ago_does_not_stop_the_server(folder, versions):
    # O cliente ``sqlite3`` abre com as chaves desligadas: um DELETE à mão deixa linhas órfãs.
    db = Database(folder / DB_NAME)
    migrate(db)
    run(db, A_TABLE, A_MESSAGE)
    raw = sqlite3.connect(folder / DB_NAME)
    raw.execute("DELETE FROM tables")
    raw.commit()
    raw.close()
    following = add_migration(versions, "op.execute('CREATE TABLE nova (x INTEGER)')")

    assert migrate(db, versions=versions) == following
    db.close()


def test_a_failed_commit_leaves_the_foreign_keys_on(folder):
    db = Database(folder / DB_NAME)
    migrate(db)

    def fail(_connection):
        raise OSError("disco cheio")

    event.listen(db.engine, "commit", fail)
    with pytest.raises(OSError, match="disco cheio"):
        db.change_schema(lambda connection: connection.execute(text(A_TABLE)))
    event.remove(db.engine, "commit", fail)

    assert rows(db, "PRAGMA foreign_keys") == [(1,)]
    assert rows(db, "SELECT * FROM tables") == []
    db.close()


def test_two_version_marks_that_disagree_are_refused(folder):
    db = Database(folder / DB_NAME)
    migrate(db)
    run(db, f"PRAGMA user_version = {LATEST - 1}")
    with pytest.raises(DatabaseError, match="ao mesmo tempo"):
        migrate(db)
    db.close()


def test_the_cascade_still_works_after_the_migrations(folder):
    db = Database(folder / DB_NAME)
    migrate(db)
    run(db, A_TABLE, A_MESSAGE)

    run(db, "DELETE FROM tables")

    assert rows(db, "SELECT * FROM chat_messages") == []
    db.close()


def test_recreating_a_table_keeps_what_points_to_it(folder, versions):
    # Mudar uma coluna recria ``tables``: com as chaves ligadas, apagar a antiga levaria o chat junto.
    db = Database(folder / DB_NAME)
    migrate(db)
    run(db, A_TABLE, A_MESSAGE)
    add_migration(
        versions,
        "with op.batch_alter_table('tables') as batch: batch.alter_column('content', new_column_name='conteudo')",
    )

    migrate(db, versions=versions)

    assert rows(db, "SELECT name FROM chat_messages") == [("Ana",)]
    run(db, "DELETE FROM tables")
    assert rows(db, "SELECT * FROM chat_messages") == []  # e as chaves voltaram ligadas
    db.close()


def test_a_migration_that_breaks_a_reference_is_undone(folder, versions):
    db = Database(folder / DB_NAME)
    migrate(db)
    run(db, A_TABLE, A_MESSAGE)
    add_migration(versions, "op.execute('DELETE FROM tables')")

    with pytest.raises(DatabaseError, match="chat_messages"):
        migrate(db, versions=versions)

    assert rows(db, "SELECT id FROM tables") == [("t",)]
    assert schema_version(db) == LATEST
    db.close()


def test_the_versions_are_numbered_without_gaps():
    numbers = sorted(int(path.name[1:5]) for path in VERSIONS.glob("v*.py"))
    assert numbers == list(range(1, LATEST + 1))


def test_migrated_schema_matches_the_orm_models(folder):
    db = Database(folder / DB_NAME)
    migrate(db)

    def drift(session):
        context = MigrationContext.configure(session.connection())
        return compare_metadata(context, Base.metadata)

    # Diferença aqui: falta a migração (``python -m devaneio.server.migrations "o que muda"``).
    assert db.read(drift) == []
    db.close()


def test_the_draft_writes_what_the_models_gained(folder, versions):
    added = Table("novidades", Base.metadata, Column("id", Text, primary_key=True))
    try:
        draft("as novidades", versions=versions)
    finally:
        Base.metadata.remove(added)

    written = versions / f"v{LATEST + 1:04d}_as_novidades.py"
    assert written.exists()
    db = Database(folder / DB_NAME)
    assert migrate(db, versions=versions) == LATEST + 1
    assert rows(db, "SELECT * FROM novidades") == []
    db.close()
