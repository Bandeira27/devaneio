"""``devaneio restaurar``: a cópia volta inteira, o que estava no lugar fica guardado e, na dúvida, nada muda."""

import os
import shutil
import sqlite3
import stat

import pytest

from conftest import CAMPAIGN_PATH
from devaneio.server.__main__ import main
from devaneio.server.cli_tools import backup_main
from devaneio.server.database import DB_NAME, Database, acquire_instance_lock
from devaneio.server.files import prepare_data_dir
from devaneio.server.migrations import LATEST, migrate

ASIDE = "devaneio.db.antes-de-restaurar-*.bak"


@pytest.fixture
def data(tmp_path):
    return prepare_data_dir(tmp_path / "dados")


@pytest.fixture
def options(data):
    return ["--campanhas", str(CAMPAIGN_PATH.parent), "--dados", str(data)]


@pytest.fixture
def copy(data, options, tmp_path):
    """Uma cópia de um banco com a configuração ``quando = antes``; no banco em uso ela já vale ``depois``."""
    db = Database(data / DB_NAME)
    migrate(db)
    db.close()
    execute(data / DB_NAME, "INSERT INTO settings VALUES ('quando', 'antes')")
    target = tmp_path / "copia.db"
    assert backup_main([str(target), *options]) == 0
    execute(data / DB_NAME, "UPDATE settings SET value = 'depois'")
    return target


def execute(path, *statements):
    connection = sqlite3.connect(path)
    for statement in statements:
        connection.execute(statement)
    connection.commit()
    connection.close()


def crash_with(path, value):
    """Deixa o banco como um servidor que caiu: a última gravação só existe no ``-wal``."""
    wal = path.with_name(f"{path.name}-wal")
    connection = sqlite3.connect(path)
    connection.execute("PRAGMA wal_autocheckpoint=0")
    connection.execute("UPDATE settings SET value = ?", (value,))
    connection.commit()
    files = {file: file.read_bytes() for file in (path, wal)}
    connection.close()  # fechar passa o -wal para o banco; desfaz isso
    for file, content in files.items():
        file.write_bytes(content)
    assert files[wal]


def when(path):
    connection = sqlite3.connect(path)
    try:
        return connection.execute("SELECT value FROM settings WHERE key = 'quando'").fetchone()[0]
    finally:
        connection.close()


def asides(data):
    return sorted(data.glob(ASIDE))


def test_the_copy_takes_the_place_and_the_old_database_is_kept(data, options, copy, capsys):
    assert main(["restaurar", str(copy), *options]) == 0

    assert when(data / DB_NAME) == "antes"
    (aside,) = asides(data)
    assert when(aside) == "depois"
    assert aside.name in capsys.readouterr().out
    assert when(copy) == "antes"  # a cópia continua lá


@pytest.mark.skipif(os.name != "posix", reason="modos POSIX")
def test_the_restored_files_are_private(data, options, copy):
    copy.chmod(0o644)

    assert main(["restaurar", str(copy), *options]) == 0

    for path in (data / DB_NAME, *asides(data)):
        assert stat.S_IMODE(path.stat().st_mode) == 0o600


def test_what_was_only_in_the_wal_is_kept_and_does_not_leak_into_the_copy(data, options, copy):
    crash_with(data / DB_NAME, "no wal")

    assert main(["restaurar", str(copy), *options]) == 0

    assert when(data / DB_NAME) == "antes"
    (aside,) = asides(data)
    assert when(aside) == "no wal"


def test_a_running_server_is_refused(data, options, copy, capsys):
    held = acquire_instance_lock(data)
    try:
        assert main(["restaurar", str(copy), *options]) == 1
    finally:
        held.close()
    assert "um banco, um servidor" in capsys.readouterr().err
    assert when(data / DB_NAME) == "depois"
    assert asides(data) == []


def not_a_database(path):
    path.write_bytes(b"nada a ver com isso" * 100)


def foreign(path):
    execute(path, "CREATE TABLE outra (x)", "PRAGMA user_version = 3")


def cut(path):
    path.write_bytes(path.read_bytes()[:20_000])


def newer(path):
    execute(path, f"PRAGMA user_version = {LATEST + 1}")


@pytest.mark.parametrize(
    ("spoil", "reason"),
    [
        (not_a_database, "não consegui ler"),
        (foreign, "não é uma cópia do banco do Devaneio"),
        (cut, "danificada"),
        (newer, "mais nova"),
    ],
)
def test_a_bad_copy_is_refused_and_nothing_changes(data, options, copy, capsys, *, spoil, reason):
    if spoil in (not_a_database, foreign):
        copy.unlink()
    spoil(copy)

    assert main(["restaurar", str(copy), *options]) == 1

    assert reason in capsys.readouterr().err
    assert when(data / DB_NAME) == "depois"
    assert asides(data) == []
    assert [p.name for p in data.iterdir() if "restaurando" in p.name] == []


def test_a_missing_copy_is_refused(data, options, copy, capsys):
    copy.unlink()
    assert main(["restaurar", str(copy), *options]) == 1
    assert "não existe" in capsys.readouterr().err
    assert when(data / DB_NAME) == "depois"


def test_the_database_itself_is_not_a_copy(data, options, copy, capsys):
    assert main(["restaurar", str(data / DB_NAME), *options]) == 1
    assert "próprio banco" in capsys.readouterr().err
    assert when(data / DB_NAME) == "depois"


def test_only_if_migrated_leaves_a_database_of_the_same_version_alone(data, options, copy, capsys):
    assert main(["restaurar", str(copy), "--se-migrou", *options]) == 0

    assert "nada a restaurar" in capsys.readouterr().out
    assert when(data / DB_NAME) == "depois"  # a jogada feita depois da cópia não se perde
    assert asides(data) == []


def test_only_if_migrated_brings_back_the_older_version(data, options, copy):
    # Uma versão mais nova que este código: é o caso de quem volta para a imagem anterior.
    execute(data / DB_NAME, f"PRAGMA user_version = {LATEST + 1}")

    assert main(["restaurar", str(copy), "--se-migrou", *options]) == 0

    assert when(data / DB_NAME) == "antes"
    assert len(asides(data)) == 1


def test_a_damaged_database_is_kept_as_it_was_and_replaced(data, options, copy):
    crash_with(data / DB_NAME, "no wal")  # o -wal que sobrou não pode cair no banco restaurado
    (data / DB_NAME).write_bytes(b"estragado" * 1000)

    assert main(["restaurar", str(copy), *options]) == 0

    assert when(data / DB_NAME) == "antes"
    (aside,) = asides(data)
    assert aside.read_bytes() == b"estragado" * 1000


def test_an_empty_folder_receives_the_copy(options, copy, tmp_path):
    fresh = tmp_path / "nova"

    assert main(["restaurar", str(copy), *options[:2], "--dados", str(fresh)]) == 0

    assert when(fresh / DB_NAME) == "antes"
    assert asides(fresh) == []


def test_a_full_disk_changes_nothing_and_leaves_no_half_copy(
    data, options, copy, capsys, monkeypatch
):
    real = shutil.copyfileobj

    def fill_up(reading, writing):
        if "antes-de-restaurar" in writing.name:
            writing.write(b"metade")
            raise OSError(28, "No space left on device")
        real(reading, writing)

    monkeypatch.setattr("shutil.copyfileobj", fill_up)

    assert main(["restaurar", str(copy), *options]) == 1

    assert "No space left" in capsys.readouterr().err
    assert when(data / DB_NAME) == "depois"
    assert asides(data) == []


def test_dying_in_the_middle_of_the_swap_leaves_a_whole_database(data, options, copy, monkeypatch):
    def die(_source, _target):
        raise KeyboardInterrupt

    monkeypatch.setattr("os.replace", die)
    crash_with(data / DB_NAME, "no wal")
    with pytest.raises(KeyboardInterrupt):
        main(["restaurar", str(copy), *options])

    assert when(data / DB_NAME) == "no wal"


@pytest.mark.skipif(os.name != "posix", reason="symlink")
def test_a_linked_database_is_restored_where_it_really_is(data, options, copy, tmp_path):
    real = tmp_path / "outro-disco.db"
    (data / DB_NAME).rename(real)
    (data / DB_NAME).symlink_to(real)

    assert main(["restaurar", str(copy), *options]) == 0

    assert (data / DB_NAME).is_symlink()
    assert when(real) == "antes"
