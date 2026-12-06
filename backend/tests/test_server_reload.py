"""Recarga automática do servidor em desenvolvimento (``--recarregar``)."""

from __future__ import annotations

import sys

import pytest
import watchfiles

import devaneio.server.__main__ as server_main
import devaneio.server.reload as reload_module
from devaneio.server.__main__ import main
from devaneio.server.reload import child_command, source_dir


def test_child_command_drops_the_flag_and_keeps_the_rest() -> None:
    command = child_command(["--porta", "9000", "--recarregar", "--sem-llm"])
    assert command[:3] == [sys.executable, "-m", "devaneio.server"]
    assert "--recarregar" not in command
    assert command[3:6] == ["--porta", "9000", "--sem-llm"]


def test_child_command_does_not_reopen_the_browser_on_every_restart() -> None:
    assert "--sem-navegador" in child_command(["--recarregar"])


def test_source_dir_is_the_package_folder() -> None:
    assert (source_dir() / "server" / "reload.py").is_file()


def test_main_hands_over_to_the_watcher(monkeypatch: pytest.MonkeyPatch) -> None:
    received: list[list[str]] = []
    monkeypatch.setattr(server_main, "watch_and_restart", lambda args: received.append(args) or 0)
    assert main(["--recarregar", "--porta", "9000"]) == 0
    assert received == [["--recarregar", "--porta", "9000"]]


def test_watcher_runs_the_child_command_over_the_source(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[tuple[tuple[object, ...], dict[str, object]]] = []

    def fake_run_process(*paths: object, **kwargs: object) -> int:
        calls.append((paths, kwargs))
        return 3

    monkeypatch.setattr(watchfiles, "run_process", fake_run_process)
    assert reload_module.watch_and_restart(["--recarregar"]) == 0
    (paths, kwargs) = calls[0]
    assert paths == (source_dir(),)
    assert kwargs["target_type"] == "command"
    assert "devaneio.server" in str(kwargs["target"])


def test_watcher_explains_when_the_library_is_missing(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setitem(sys.modules, "watchfiles", None)
    assert reload_module.watch_and_restart(["--recarregar"]) == 1
    assert "watchfiles" in capsys.readouterr().err
