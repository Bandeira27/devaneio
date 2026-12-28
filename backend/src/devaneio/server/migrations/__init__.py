"""Migrações do banco com o Alembic: um arquivo por versão em ``versions/``, numerados e em ordem.

Cada migração roda **inteira numa só transação** ``BEGIN IMMEDIATE``, junto com a versão nova: se algo falha no meio, DDL e
versão voltam juntos e a próxima subida tenta de novo. Só roda o que o banco ainda não tem. Antes de migrar um banco que já
tem dados, sai uma cópia consistente ao lado.

A versão fica na tabela do Alembic e, espelhada, em ``PRAGMA user_version``. Um banco de antes do Alembic só tem a segunda,
e a primeira migração que ele receber o registra. Para criar uma migração: ``python -m devaneio.server.migrations``.
"""

from __future__ import annotations

from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import text
from sqlalchemy.engine import Connection
from sqlalchemy.orm import Session

from ..database import Database
from ..errors import DatabaseError

HERE = Path(__file__).parent
VERSIONS = HERE / "versions"


def revision_id(version: int) -> str:
    """O nome da versão no Alembic: ``0007``."""
    return f"{version:04d}"


def config_for(versions: Path = VERSIONS, connection: Connection | None = None) -> Config:
    """A configuração do Alembic para uma pasta de versões e, para rodar algo, a conexão já em transação."""
    config = Config()
    config.set_main_option("script_location", str(HERE).replace("%", "%%"))
    config.set_main_option("path_separator", "newline")
    config.set_main_option("version_locations", str(versions).replace("%", "%%"))
    config.set_main_option("file_template", "v%%(rev)s_%%(slug)s")
    config.attributes["connection"] = connection
    return config


def latest_version(versions: Path = VERSIONS) -> int:
    """A última versão que uma pasta de migrações conhece."""
    return int(ScriptDirectory.from_config(config_for(versions)).get_current_head() or 0)


LATEST = latest_version()


def schema_version(db: Database) -> int:
    """A versão do esquema gravada no arquivo (0 = banco novo)."""

    def read(session: Session) -> int:
        return int(session.execute(text("PRAGMA user_version")).scalar_one())

    return db.read(read)


def migrate(db: Database, *, versions: Path = VERSIONS) -> int:
    """Leva o banco à última versão e devolve a versão final.

    ``DatabaseError`` se o arquivo é de uma versão mais nova que este código, se tem tabelas mas nenhuma versão
    (não é um banco do Devaneio) ou se as duas marcas de versão discordam (alguém mexeu à mão).
    """
    latest = latest_version(versions)
    current = schema_version(db)
    if current > latest:
        raise DatabaseError(
            f"o banco é de uma versão mais nova (esquema {current}; este servidor entende até {latest})"
        )
    if current == 0 and _has_tables(db):
        raise DatabaseError("o arquivo do banco tem tabelas, mas não é um banco do Devaneio")
    recorded = _alembic_version(db)
    if recorded not in (None, current):
        raise DatabaseError(
            f"o banco diz ser das versões {current} e {recorded} ao mesmo tempo; restaure uma cópia"
        )
    if current == latest:
        return current
    if current > 0:
        db.backup_to(db.path.with_name(f"{db.path.name}.pre-v{current}.bak"))
    for version in range(current + 1, latest + 1):

        def step(connection: Connection, version: int = version) -> None:
            config = config_for(versions, connection)
            before_alembic = not MigrationContext.configure(connection).get_current_heads()
            if before_alembic and version > 1:
                command.stamp(config, revision_id(version - 1))
            command.upgrade(config, revision_id(version))

        db.change_schema(step)
    return latest


def _alembic_version(db: Database) -> int | None:
    """A versão na tabela do Alembic, ou ``None`` num banco de antes dele."""

    def read(session: Session) -> int | None:
        heads = MigrationContext.configure(session.connection()).get_current_heads()
        return int(heads[0]) if heads else None

    return db.read(read)


def _has_tables(db: Database) -> bool:
    def count(session: Session) -> int:
        return int(
            session.execute(
                text("SELECT count(*) FROM sqlite_master WHERE type = 'table'")
            ).scalar_one()
        )

    return db.read(count) > 0
