"""O listener das métricas: um segundo servidor HTTP, só em loopback, que atende apenas ``GET /metrics``.

Fica fora da tabela de rotas da API de propósito: aquela tabela gera o ``openapi.json``, o contrato público, e as
métricas são de quem hospeda. Como escuta só em ``127.0.0.1``, um proxy que publica a porta do app não as publica.
"""

from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from .metrics import Metrics

CONTENT_TYPE = "text/plain; version=0.0.4; charset=utf-8"
LOOPBACK = "127.0.0.1"


class MetricsServer(ThreadingHTTPServer):
    """Servidor HTTP das métricas, ligado ao registro que a API alimenta."""

    daemon_threads = True

    def __init__(self, port: int, metrics: Metrics) -> None:
        super().__init__((LOOPBACK, port), MetricsHandler)
        self.metrics = metrics


class MetricsHandler(BaseHTTPRequestHandler):
    """Responde ``GET /metrics``; qualquer outro caminho é 404 e qualquer outro método, 405."""

    server: MetricsServer
    server_version = "devaneio"
    sys_version = ""
    timeout = 15  # segundos sem dados: cliente que some não prende a thread

    def do_GET(self) -> None:
        """Entrega o texto do Prometheus em ``/metrics``."""
        if urlsplit(self.path).path != "/metrics":
            self._answer(404, b"")
            return
        self._answer(200, self.server.metrics.render().encode(), CONTENT_TYPE)

    def do_POST(self) -> None:
        """Só ``GET`` vale."""
        self._answer(405, b"")

    do_PUT = do_PATCH = do_DELETE = do_OPTIONS = do_POST

    def do_HEAD(self) -> None:
        """Só ``GET`` vale."""
        self._answer(405, b"")

    def _answer(self, status: int, body: bytes, content_type: str | None = None) -> None:
        self.send_response(status)
        if content_type is not None:
            self.send_header("Content-Type", content_type)
        if status == 405:
            self.send_header("Allow", "GET")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        self.end_headers()
        if body:
            self.wfile.write(body)

    def log_message(self, format: str, *args: object) -> None:
        """Sem registro: o Prometheus consulta de tempos em tempos e encheria o log da mesa."""


def make_metrics_server(port: int, metrics: Metrics) -> MetricsServer:
    """Cria o listener das métricas em ``127.0.0.1:port`` (0 escolhe uma porta livre), sem iniciá-lo."""
    return MetricsServer(port, metrics)
