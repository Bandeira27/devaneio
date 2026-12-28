"""``devaneio restaurar``: põe uma cópia no lugar do banco do servidor, que precisa estar parado.

Um banco SQLite em uso são até três arquivos: gravações recentes ficam no ``-wal``. Por isso a cópia é preparada e conferida
à parte, o banco atual é guardado inteiro, e só então um toma o lugar do outro, sem herdar o ``-wal`` antigo.
"""

from __future__ import annotations

import os
import shutil
import sqlite3
import sys
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path

from .cli_tools import tool_parser
from .database import DB_NAME, acquire_instance_lock
from .errors import DatabaseError
from .files import create_private_file, prepare_data_dir
from .folders import resolve_folders
from .migrations import LATEST

SIDES = ("-wal", "-shm")
_INCOMING = f"{DB_NAME}.restaurando"


def restore_main(argv: list[str]) -> int:
    """Lê a linha de comando e restaura; devolve o código de saída."""
    parser = tool_parser(
        "restaurar",
        "Põe uma cópia ('devaneio backup', o backup automático ou devaneio.db.pre-vN.bak) no lugar do banco, com o "
        "servidor parado. O banco atual fica guardado ao lado; o que foi jogado depois da cópia sai do jogo.",
    )
    parser.add_argument("copia", type=Path, help="o arquivo da cópia")
    parser.add_argument(
        "--se-migrou",
        action="store_true",
        help="só restaura se o banco atual for de uma versão mais nova que a da cópia (para desfazer uma atualização)",
    )
    args = parser.parse_args(argv)
    try:
        _, data_dir, _ = resolve_folders(args, Path.cwd())
        print(restore(args.copia, data_dir, only_if_migrated=args.se_migrou))
    except (ValueError, DatabaseError, OSError) as exc:
        print(f"erro: {exc}", file=sys.stderr)
        return 1
    return 0


def restore(source: Path, data_dir: Path, *, only_if_migrated: bool = False) -> str:
    """Troca o banco de ``data_dir`` pela cópia ``source`` e devolve o que foi feito, para mostrar ao dono.

    ``DatabaseError`` se o servidor está de pé ou se a cópia não serve; nesses casos o banco fica como estava.
    """
    source = source.resolve()
    if not source.is_file():
        raise DatabaseError(f"a cópia {source} não existe")
    data_dir = prepare_data_dir(data_dir)
    current = (data_dir / DB_NAME).resolve()  # o ``-wal`` mora ao lado do arquivo real
    if source in (current, *_sides(current)):
        raise DatabaseError("a cópia não pode ser um arquivo do próprio banco")
    lock = acquire_instance_lock(data_dir)
    incoming = current.with_name(_INCOMING)
    try:
        _copy_whole(source, incoming)
        version = _checked_version(incoming)
        if only_if_migrated and current.exists() and _version(current) <= version:
            return "O banco não foi migrado depois da cópia: nada a restaurar."
        kept = _keep_aside(current) if current.exists() else None
        # O ``-wal`` sai antes da troca: com ele no lugar, gravações do banco antigo cairiam no restaurado.
        for side in _sides(current):
            side.unlink(missing_ok=True)
        os.replace(incoming, current)
    finally:
        for leftover in (incoming, *_sides(incoming)):
            leftover.unlink(missing_ok=True)
        if lock is not None:
            lock.close()
    done = f"Banco restaurado de {source} (versão {version})."
    return done if kept is None else f"{done} O que estava no lugar ficou em {kept}."


def _sides(database: Path) -> tuple[Path, ...]:
    return tuple(database.with_name(database.name + suffix) for suffix in SIDES)


def _copy_whole(source: Path, target: Path) -> None:
    """Copia o banco com o que ainda está no ``-wal``, num arquivo só do dono, e grava no disco."""
    wal = "-wal"
    for origin, destination in (
        (source, target),
        (Path(f"{source}{wal}"), Path(f"{target}{wal}")),
    ):
        destination.unlink(missing_ok=True)
        if origin.exists():
            create_private_file(destination, exclusive=True)
            with origin.open("rb") as reading, destination.open("wb") as writing:
                shutil.copyfileobj(reading, writing)
                writing.flush()
                os.fsync(writing.fileno())


def _checked_version(database: Path) -> int:
    """A versão da cópia, já num arquivo só; ``DatabaseError`` se ela não pode virar o banco deste servidor."""
    try:
        with closing(sqlite3.connect(database)) as connection:
            connection.execute("PRAGMA wal_checkpoint(TRUNCATE)")
            tables = {
                row[0]
                for row in connection.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
            }
            version = int(connection.execute("PRAGMA user_version").fetchone()[0])
            sound = connection.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    except sqlite3.DatabaseError as exc:
        if "malformed" in str(exc):
            raise DatabaseError("a cópia está danificada") from exc
        raise DatabaseError(f"não consegui ler a cópia: {exc}") from exc
    if version < 1 or "settings" not in tables:
        raise DatabaseError("o arquivo não é uma cópia do banco do Devaneio")
    if version > LATEST:
        raise DatabaseError(
            f"a cópia é de uma versão mais nova (esquema {version}; este programa entende até {LATEST})"
        )
    if not sound:
        raise DatabaseError("a cópia está danificada")
    return version


def _version(database: Path) -> int:
    try:
        with closing(sqlite3.connect(database)) as connection:
            return int(connection.execute("PRAGMA user_version").fetchone()[0])
    except sqlite3.DatabaseError as exc:
        raise DatabaseError(f"não consegui ler a versão do banco atual: {exc}") from exc


def _keep_aside(current: Path) -> Path:
    """Guarda o banco atual ao lado, mesmo danificado, e devolve o arquivo."""
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%S%fZ")
    kept = current.with_name(f"{DB_NAME}.antes-de-restaurar-{stamp}.bak")
    try:
        _copy_whole(current, kept)
    except OSError:  # disco cheio: um arquivo pela metade passaria por cópia boa
        for partial in (kept, *_sides(kept)):
            partial.unlink(missing_ok=True)
        raise
    try:
        # No atual também: uma queda no meio da troca, já sem o ``-wal``, encontraria um banco inteiro.
        for database in (kept, current):
            with closing(sqlite3.connect(database)) as connection:
                connection.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    except sqlite3.DatabaseError:
        print("aviso: o banco atual está danificado; guardei como estava.", file=sys.stderr)
    return kept
