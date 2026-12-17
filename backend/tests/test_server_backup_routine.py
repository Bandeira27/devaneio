"""A rotina de backup do servidor: uma cópia por intervalo, só as N mais novas ficam, nada mais é apagado."""

import os
import sqlite3
import stat

import pytest

from conftest import CAMPAIGN_PATH, make_storage
from devaneio.server import __main__ as entry
from devaneio.server.auto_backup import BackupRoutine

DAY = 86400.0
START = 1_800_000_000.0  # um instante qualquer, em segundos (UTC)
posix_only = pytest.mark.skipif(os.name != "posix", reason="modos POSIX")


class Clock:
    def __init__(self, now=START):
        self.now = now

    def __call__(self):
        return self.now


@pytest.fixture
def db(tmp_path):
    return make_storage(tmp_path / "dados", max_tables=5)._db


def names(folder):
    return sorted(p.name for p in folder.iterdir())


def test_the_first_call_writes_a_copy_that_opens_as_a_database(db, tmp_path):
    folder = tmp_path / "copias"
    routine = BackupRoutine(db, folder, clock=Clock())
    written = routine.backup_if_due()
    assert written is not None
    assert written.parent == folder
    copy = sqlite3.connect(written)
    assert copy.execute("SELECT count(*) FROM tables").fetchone() == (0,)
    copy.close()


@posix_only
def test_the_copy_and_its_folder_are_private(db, tmp_path):
    folder = tmp_path / "copias"
    written = BackupRoutine(db, folder, clock=Clock()).backup_if_due()
    assert stat.S_IMODE(written.stat().st_mode) == 0o600
    assert stat.S_IMODE(folder.stat().st_mode) == 0o700


def test_nothing_is_written_before_the_interval_and_another_copy_after_it(db, tmp_path):
    clock = Clock()
    routine = BackupRoutine(db, tmp_path / "copias", every=DAY, clock=clock)
    assert routine.backup_if_due() is not None
    clock.now += DAY - 1
    assert routine.backup_if_due() is None
    clock.now += 1
    assert routine.backup_if_due() is not None
    assert len(names(tmp_path / "copias")) == 2


def test_a_restarted_server_does_not_back_up_again_inside_the_interval(db, tmp_path):
    clock = Clock()
    BackupRoutine(db, tmp_path / "copias", clock=clock).backup_if_due()
    clock.now += 3600
    assert BackupRoutine(db, tmp_path / "copias", clock=clock).backup_if_due() is None


def test_only_the_newest_copies_are_kept_and_foreign_files_stay(db, tmp_path):
    folder = tmp_path / "copias"
    clock = Clock()
    routine = BackupRoutine(db, folder, every=DAY, keep=3, clock=clock)
    routine.backup_if_due()
    (folder / "nota.txt").write_text("minha", encoding="utf-8")
    (folder / "backup-velho.db").write_text("não é do formato", encoding="utf-8")
    for _ in range(4):
        clock.now += DAY
        routine.backup_if_due()
    mine = [n for n in names(folder) if n.startswith("backup-2")]
    assert len(mine) == 3
    assert mine == sorted(mine)[-3:]
    assert mine[-1].startswith("backup-2027")
    assert {"nota.txt", "backup-velho.db"} <= set(names(folder))


def test_a_failed_copy_leaves_nothing_behind_and_the_next_try_works(db, tmp_path, monkeypatch):
    folder = tmp_path / "copias"
    routine = BackupRoutine(db, folder, clock=Clock())

    def broken(*_args, **_kwargs):
        raise sqlite3.OperationalError("disco cheio")

    monkeypatch.setattr(type(db), "backup_to", broken)
    with pytest.raises(sqlite3.OperationalError):
        routine.backup_if_due()
    assert names(folder) == []
    monkeypatch.undo()
    assert routine.backup_if_due() is not None


def test_the_background_loop_backs_up_on_start_and_stops_cleanly(db, tmp_path):
    folder = tmp_path / "copias"
    routine = BackupRoutine(db, folder, clock=Clock())
    routine.start()
    routine.stop()  # espera a primeira rodada terminar
    assert len(names(folder)) == 1


def _serve_and_quit(monkeypatch):
    class Quiet:
        server_address = ("127.0.0.1", 0)

        def serve_forever(self):
            raise KeyboardInterrupt

        def server_close(self):
            pass

    monkeypatch.setattr(entry, "make_server", lambda *_args, **_kwargs: Quiet())


def test_the_server_with_a_backup_folder_writes_a_copy_on_start(tmp_path, monkeypatch, capsys):
    root = tmp_path / "campanhas"
    root.mkdir()
    (root / "sombra-do-vale.json").write_text(
        CAMPAIGN_PATH.read_text(encoding="utf-8"), encoding="utf-8"
    )
    _serve_and_quit(monkeypatch)
    args = [
        "--campanhas",
        str(root),
        "--dados",
        str(tmp_path / "d"),
        "--sem-navegador",
        "--porta",
        "0",
    ]
    assert entry.main([*args, "--backup-dir", str(tmp_path / "copias")]) == 0
    assert "Backup automático" in capsys.readouterr().out
    assert len(names(tmp_path / "copias")) == 1


def test_the_server_without_a_backup_folder_writes_no_copies(tmp_path, monkeypatch):
    root = tmp_path / "campanhas"
    root.mkdir()
    (root / "sombra-do-vale.json").write_text(
        CAMPAIGN_PATH.read_text(encoding="utf-8"), encoding="utf-8"
    )
    _serve_and_quit(monkeypatch)
    args = [
        "--campanhas",
        str(root),
        "--dados",
        str(tmp_path / "d"),
        "--sem-navegador",
        "--porta",
        "0",
    ]
    assert entry.main(args) == 0
    assert not (tmp_path / "copias").exists()


def test_a_backup_that_keeps_no_copy_is_refused(tmp_path):
    with pytest.raises(SystemExit) as stopped:
        entry.main(["--dados", str(tmp_path / "d"), "--backup-guardar", "0"])
    assert stopped.value.code == 2
