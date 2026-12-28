"""O ambiente do Alembic: a conexão vem de quem chama (``__init__``), que já abriu a transação."""

from typing import Any

from alembic import context
from alembic.runtime.migration import MigrationContext, MigrationInfo
from sqlalchemy import text

from devaneio.server.orm import Base


def _mirror_version(ctx: MigrationContext, step: MigrationInfo, *_: Any, **__: Any) -> None:
    """Grava a versão também em ``user_version``: é o que um servidor antigo lê para recusar um banco mais novo."""
    connection = ctx.connection
    assert connection is not None  # noqa: S101 — só há modo com banco
    connection.execute(text(f"PRAGMA user_version = {int(str(step.up_revision_id))}"))


context.configure(
    connection=context.config.attributes["connection"],
    target_metadata=Base.metadata,
    render_as_batch=True,  # o SQLite muda coluna recriando a tabela
    on_version_apply=_mirror_version,
)
context.run_migrations()
