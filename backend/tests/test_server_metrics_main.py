"""A opção ``--porta-metricas`` do servidor: desligada por padrão, ligada só em loopback."""

import socket

import pytest

from conftest import CAMPAIGN_PATH
from devaneio.server import __main__ as entry
from devaneio.server.metrics import Metrics


def quiet_server(monkeypatch):
    """Troca o servidor da API por um que sai na hora e guarda com que argumentos foi criado."""
    seen = {}

    class Quiet:
        server_address = ("127.0.0.1", 0)

        def serve_forever(self):
            raise KeyboardInterrupt

        def server_close(self):
            pass

    def make(*_args, **kwargs):
        seen.update(kwargs)
        return Quiet()

    monkeypatch.setattr(entry, "make_server", make)
    return seen


def base_args(tmp_path):
    root = tmp_path / "campanhas"
    root.mkdir()
    (root / "sombra-do-vale.json").write_text(
        CAMPAIGN_PATH.read_text(encoding="utf-8"), encoding="utf-8"
    )
    return [
        "--campanhas",
        str(root),
        "--dados",
        str(tmp_path / "d"),
        "--sem-navegador",
        "--porta",
        "0",
    ]


def test_metrics_are_off_by_default(tmp_path, monkeypatch, capsys):
    seen = quiet_server(monkeypatch)
    assert entry.main(base_args(tmp_path)) == 0
    assert seen["metrics"] is None
    assert "/metrics" not in capsys.readouterr().out


def test_the_flag_turns_metrics_on_and_says_where_they_are(tmp_path, monkeypatch, capsys):
    seen = quiet_server(monkeypatch)
    assert entry.main([*base_args(tmp_path), "--porta-metricas", "0"]) == 0
    assert isinstance(seen["metrics"], Metrics)
    assert "http://127.0.0.1:" in capsys.readouterr().out


@pytest.mark.parametrize("port", ["-1", "65536"])
def test_a_port_outside_the_range_is_refused(tmp_path, port):
    with pytest.raises(SystemExit) as stopped:
        entry.main([*base_args(tmp_path), "--porta-metricas", port])
    assert stopped.value.code == 2


def test_the_metrics_port_cannot_be_the_app_port(tmp_path):
    args = base_args(tmp_path)
    args[args.index("--porta") + 1] = "8123"
    with pytest.raises(SystemExit) as stopped:
        entry.main([*args, "--porta-metricas", "8123"])
    assert stopped.value.code == 2


def test_a_busy_metrics_port_stops_the_server_with_an_error(tmp_path, monkeypatch, capsys):
    quiet_server(monkeypatch)
    with socket.socket() as busy:
        busy.bind(("127.0.0.1", 0))
        taken = busy.getsockname()[1]
        assert entry.main([*base_args(tmp_path), "--porta-metricas", str(taken)]) == 1
    assert "métricas" in capsys.readouterr().err
