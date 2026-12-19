"""O registro das métricas do servidor, no formato texto do Prometheus.

Escrito à mão, sem biblioteca: contadores e histogramas em memória, protegidos por um lock, que zeram quando o
servidor reinicia (o consumidor trata isso com ``rate()``). Todo rótulo vem de um conjunto fechado: a rota é o
padrão da tabela de rotas, nunca o caminho real, e nada de mesa, jogador ou conta entra aqui.
"""

from __future__ import annotations

import threading

HTTP_BUCKETS: tuple[float, ...] = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10)
KNOWN_METHODS = frozenset({"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"})
PREFIX = "devaneio_"


def status_class(status: int) -> str:
    """A classe do status: ``2xx``, ``3xx``, ``4xx`` ou ``5xx`` (o que sai disso vira ``5xx``)."""
    return f"{min(max(status // 100, 2), 5)}xx"


def escape(value: str) -> str:
    """Escapa um valor de rótulo: barra, aspas e quebra de linha não podem quebrar o formato."""
    return value.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


def number(value: float) -> str:
    """Escreve um número sem zeros à toa: ``1``, ``0.005``, ``2.5``."""
    return format(value, ".10g")


class Histogram:
    """Um histograma com buckets fixos; ``counts`` guarda quantas observações caíram em cada faixa."""

    def __init__(self, buckets: tuple[float, ...]) -> None:
        self.buckets = buckets
        self.counts = [0] * len(buckets)
        self.total = 0
        self.sum = 0.0

    def observe(self, seconds: float) -> None:
        """Soma a observação na primeira faixa que a comporta (e no total, que é o ``+Inf``)."""
        for index, bound in enumerate(self.buckets):
            if seconds <= bound:
                self.counts[index] += 1
                break
        self.total += 1
        self.sum += seconds


class Metrics:
    """Os contadores, gauges e histogramas do servidor, com a saída em texto do Prometheus."""

    def __init__(self, *, version: str, commit: str) -> None:
        self._version = version
        self._commit = commit
        self._lock = threading.Lock()
        self._requests: dict[tuple[str, str, str], int] = {}
        self._durations: dict[str, Histogram] = {}
        self._connections_open = 0
        self._connections_rejected = 0

    def observe_request(self, route: str, method: str, status: int, seconds: float) -> None:
        """Conta um pedido atendido: ``route`` é o padrão da rota, nunca o caminho real."""
        method = method if method in KNOWN_METHODS else "OTHER"
        key = (route, method, status_class(status))
        with self._lock:
            self._requests[key] = self._requests.get(key, 0) + 1
            histogram = self._durations.setdefault(route, Histogram(HTTP_BUCKETS))
            histogram.observe(seconds)

    def connection_opened(self) -> None:
        """Uma conexão foi aceita e ocupa uma vaga."""
        with self._lock:
            self._connections_open += 1

    def connection_closed(self) -> None:
        """Uma conexão aceita terminou e devolveu a vaga."""
        with self._lock:
            self._connections_open -= 1

    def connection_rejected(self) -> None:
        """Uma conexão foi recusada com 503 porque o teto de conexões estava cheio."""
        with self._lock:
            self._connections_rejected += 1

    def render(self) -> str:
        """O texto do Prometheus (versão 0.0.4) com todas as métricas, uma foto consistente do momento."""
        with self._lock:
            requests = dict(self._requests)
            durations = {
                route: (list(h.counts), h.total, h.sum) for route, h in self._durations.items()
            }
            connections_open = self._connections_open
            connections_rejected = self._connections_rejected
        out: list[str] = []
        self._head(out, "http_requests_total", "counter", "Pedidos HTTP atendidos.")
        for (route, method, klass), count in sorted(requests.items()):
            labels = f'route="{escape(route)}",method="{method}",status_class="{klass}"'
            out.append(f"{PREFIX}http_requests_total{{{labels}}} {count}")
        name = "http_request_duration_seconds"
        self._head(out, name, "histogram", "Duração dos pedidos HTTP, em segundos.")
        for route, (counts, total, seconds) in sorted(durations.items()):
            label = f'route="{escape(route)}"'
            running = 0
            for bound, count in zip(HTTP_BUCKETS, counts, strict=True):
                running += count
                out.append(f'{PREFIX}{name}_bucket{{{label},le="{number(bound)}"}} {running}')
            out.append(f'{PREFIX}{name}_bucket{{{label},le="+Inf"}} {total}')
            out.append(f"{PREFIX}{name}_sum{{{label}}} {number(seconds)}")
            out.append(f"{PREFIX}{name}_count{{{label}}} {total}")
        self._head(out, "http_connections_open", "gauge", "Conexões abertas agora.")
        out.append(f"{PREFIX}http_connections_open {connections_open}")
        self._head(
            out,
            "http_connections_rejected_total",
            "counter",
            "Conexões recusadas com 503 por falta de vaga.",
        )
        out.append(f"{PREFIX}http_connections_rejected_total {connections_rejected}")
        self._head(out, "build_info", "gauge", "Versão e commit do servidor (valor sempre 1).")
        labels = f'version="{escape(self._version)}",commit="{escape(self._commit)}"'
        out.append(f"{PREFIX}build_info{{{labels}}} 1")
        return "\n".join(out) + "\n"

    @staticmethod
    def _head(out: list[str], name: str, kind: str, help_text: str) -> None:
        out.append(f"# HELP {PREFIX}{name} {help_text}")
        out.append(f"# TYPE {PREFIX}{name} {kind}")
