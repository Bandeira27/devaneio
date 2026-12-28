"""Cria o rascunho de uma migração: ``python -m devaneio.server.migrations "o que muda"``.

Compara as classes de ``orm.py`` com um banco temporário na última versão e escreve em ``versions/`` o que falta. É um
rascunho: leia antes de commitar. O Alembic não percebe coluna renomeada (vê uma sumir e outra nascer, e os dados se
perdem) nem preenche coluna nova obrigatória numa tabela que já tem linhas.
"""

from __future__ import annotations

import argparse
import tempfile
from pathlib import Path

from alembic import command
from sqlalchemy.engine import Connection

from ..database import DB_NAME, Database
from . import VERSIONS, config_for, migrate, revision_id


def draft(message: str, *, versions: Path = VERSIONS) -> None:
    """Escreve em ``versions`` a migração que leva a última versão até as classes do ORM."""
    with tempfile.TemporaryDirectory() as folder:
        db = Database(Path(folder) / DB_NAME)
        try:
            following = migrate(db, versions=versions) + 1

            def compare(connection: Connection) -> None:
                command.revision(
                    config_for(versions, connection),
                    message=message,
                    autogenerate=True,
                    rev_id=revision_id(following),
                    version_path=str(versions),
                )

            db.change_schema(compare)
        finally:
            db.close()


def main(argv: list[str] | None = None) -> int:
    """Lê a descrição da linha de comando e cria o rascunho."""
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("message", help="o que muda, numa frase curta")
    draft(parser.parse_args(argv).message)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
