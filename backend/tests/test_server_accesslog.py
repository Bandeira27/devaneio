"""Linha de registro de acessos: colunas, cor e rotas longas."""

from datetime import datetime

import pytest

from devaneio.server.accesslog import (
    GREEN,
    RED,
    access_line,
    duration_text,
    shorten,
    status_color,
    use_color,
)
from devaneio.server.banner import banner

WHEN = datetime(2026, 12, 1, 14, 3, 22)


def line(**changes):
    values = {
        "when": WHEN,
        "client": "127.0.0.1",
        "method": "GET",
        "path": "/campaigns",
        "status": 200,
        "seconds": 0.012,
        "color": False,
    }
    return access_line(**{**values, **changes})


def test_a_plain_line_has_time_method_path_status_and_duration():
    text = line()
    assert text.startswith("14:03:22 GET     /campaigns")
    assert text.endswith("200   12 ms")


def test_only_a_client_outside_this_machine_is_shown():
    assert "127.0.0.1" not in line()
    assert line(client="192.0.2.7").endswith("192.0.2.7")


def test_color_is_off_without_a_terminal_and_on_with_one():
    assert "\033[" not in line()
    colored = line(color=True)
    assert GREEN in colored
    assert RED in line(color=True, status=500)


def test_a_missing_duration_and_a_non_numeric_status_still_make_a_line():
    assert line(seconds=None, status="-").endswith("-")


@pytest.mark.parametrize(
    ("status", "color"), [(200, "\033[32m"), (302, "\033[36m"), (404, "\033[33m"), (503, RED)]
)
def test_status_color_follows_the_class(status, color):
    assert status_color(status) == color


def test_long_paths_are_cut_in_the_middle_to_keep_the_columns():
    path = "/tables/" + "a" * 80 + "/events"
    cut = shorten(path)
    assert len(cut) == 46
    assert "…" in cut
    assert cut.startswith("/tables/")
    assert cut.endswith("/events")
    assert shorten("/curta") == "/curta"


@pytest.mark.parametrize(
    ("seconds", "text"), [(0.0005, "500 µs"), (0.0123, "12 ms"), (1.44, "1.4 s")]
)
def test_duration_text(seconds, text):
    assert duration_text(seconds) == text


class Stream:
    def __init__(self, tty):
        self.tty = tty

    def isatty(self):
        return self.tty


def test_use_color_needs_a_terminal_and_respects_no_color(monkeypatch):
    monkeypatch.delenv("NO_COLOR", raising=False)
    monkeypatch.setenv("TERM", "xterm")
    assert use_color(Stream(True))
    assert not use_color(Stream(False))
    monkeypatch.setenv("NO_COLOR", "1")
    assert not use_color(Stream(True))
    monkeypatch.delenv("NO_COLOR")
    monkeypatch.setenv("TERM", "dumb")
    assert not use_color(Stream(True))


def test_the_opening_banner_lists_address_folders_editor_and_llm(tmp_path):
    text = banner(
        address="http://127.0.0.1:8765",
        campaigns=2,
        campaigns_dir=tmp_path,
        data_dir=tmp_path,
        editor_url="http://localhost:8765",
        llm="modelo em servidor",
        color=False,
    )
    assert "Endereço   http://127.0.0.1:8765" in text
    assert "Campanhas  2 em" in text
    assert "Editor     http://localhost:8765 (só neste computador)" in text
    assert "modelo em servidor" in text
    assert "\033[" not in text


def test_the_banner_says_when_editor_and_llm_are_off(tmp_path):
    text = banner(
        address="a",
        campaigns=0,
        campaigns_dir=tmp_path,
        data_dir=tmp_path,
        editor_url=None,
        llm=None,
        color=True,
    )
    assert "Editor     desligado" in text.replace("\033[2m", "").replace("\033[0m", "")


def test_control_characters_never_reach_the_terminal():
    text = line(method="GE\x1bT", path="/x\x1b]0;forjado\x07\x9b31m\ny", client="10.0.0.1\x1b[2J")
    assert text.isprintable()
    assert "/x\\x1b]0;forjado\\x07\\x9b31m\\x0ay" in text
