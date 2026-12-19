"""O registro das métricas do servidor, no formato texto do Prometheus.

Escrito à mão, sem biblioteca: contadores e histogramas em memória, protegidos por um lock, que zeram quando o
servidor reinicia (o consumidor trata isso com ``rate()``). Todo rótulo vem de um conjunto fechado: a rota é o
padrão da tabela de rotas, nunca o caminho real, e nada de mesa, jogador ou conta entra aqui.
"""

from __future__ import annotations

import threading
from collections.abc import Callable, Mapping

HTTP_BUCKETS: tuple[float, ...] = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10)
LLM_BUCKETS: tuple[float, ...] = (0.5, 1, 2, 5, 10, 20, 30, 60)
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
        self._llm_requests: dict[tuple[str, str], int] = {}
        self._llm_durations: dict[str, Histogram] = {}
        self._gauges: list[Gauge] = []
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

    def observe_llm(self, kind: str, result: str, seconds: float) -> None:
        """Conta uma chamada que chegou ao LLM (``result``: ``ok`` ou ``error``) e a sua duração."""
        with self._lock:
            key = (kind, result)
            self._llm_requests[key] = self._llm_requests.get(key, 0) + 1
            histogram = self._llm_durations.setdefault(kind, Histogram(LLM_BUCKETS))
            histogram.observe(seconds)

    def observe_llm_limited(self, kind: str) -> None:
        """Conta um pedido que o portão recusou (intervalo, vaga ocupada ou teto do dia): nem chegou ao LLM."""
        with self._lock:
            key = (kind, "limited")
            self._llm_requests[key] = self._llm_requests.get(key, 0) + 1

    def add_gauge(self, name: str, help_text: str, read: Callable[[], float | None]) -> None:
        """Registra um gauge lido na hora de montar o texto; ``None`` deixa o gauge sem amostra."""
        self._gauges.append(Gauge(name, help_text, None, lambda: _single(read())))

    def add_counter(self, name: str, help_text: str, read: Callable[[], float | None]) -> None:
        """Registra um contador que vive fora do registro e é lido na hora de montar o texto."""
        self._gauges.append(Gauge(name, help_text, None, lambda: _single(read()), "counter"))

    def add_labelled_gauge(
        self, name: str, help_text: str, label: str, read: Callable[[], Mapping[str, float]]
    ) -> None:
        """Registra um gauge com uma amostra por valor do rótulo ``label``, lido na hora de montar o texto."""
        self._gauges.append(Gauge(name, help_text, label, read))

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
            durations = _frozen(self._durations)
            llm_requests = dict(self._llm_requests)
            llm_durations = _frozen(self._llm_durations)
            connections_open = self._connections_open
            connections_rejected = self._connections_rejected
        out: list[str] = []
        self._head(out, "http_requests_total", "counter", "Pedidos HTTP atendidos.")
        for (route, method, klass), count in sorted(requests.items()):
            labels = f'route="{escape(route)}",method="{method}",status_class="{klass}"'
            out.append(f"{PREFIX}http_requests_total{{{labels}}} {count}")
        self._histogram(
            out,
            "http_request_duration_seconds",
            "Duração dos pedidos HTTP, em segundos.",
            ("route", HTTP_BUCKETS, durations),
        )
        self._head(out, "http_connections_open", "gauge", "Conexões abertas agora.")
        out.append(f"{PREFIX}http_connections_open {connections_open}")
        self._head(
            out,
            "http_connections_rejected_total",
            "counter",
            "Conexões recusadas com 503 por falta de vaga.",
        )
        out.append(f"{PREFIX}http_connections_rejected_total {connections_rejected}")
        self._head(out, "llm_requests_total", "counter", "Pedidos ao mestre (LLM), por resultado.")
        for (kind, result), count in sorted(llm_requests.items()):
            out.append(f'{PREFIX}llm_requests_total{{kind="{kind}",result="{result}"}} {count}')
        self._histogram(
            out,
            "llm_request_duration_seconds",
            "Duração das chamadas ao LLM, em segundos.",
            ("kind", LLM_BUCKETS, llm_durations),
        )
        for gauge in self._gauges:
            self._render_gauge(out, gauge)
        self._head(out, "build_info", "gauge", "Versão e commit do servidor (valor sempre 1).")
        labels = f'version="{escape(self._version)}",commit="{escape(self._commit)}"'
        out.append(f"{PREFIX}build_info{{{labels}}} 1")
        return "\n".join(out) + "\n"

    @staticmethod
    def _histogram(
        out: list[str],
        name: str,
        help_text: str,
        series: tuple[str, tuple[float, ...], dict[str, tuple[list[int], int, float]]],
    ) -> None:
        label_name, buckets, data = series
        Metrics._head(out, name, "histogram", help_text)
        for value, (counts, total, seconds) in sorted(data.items()):
            label = f'{label_name}="{escape(value)}"'
            running = 0
            for bound, count in zip(buckets, counts, strict=True):
                running += count
                out.append(f'{PREFIX}{name}_bucket{{{label},le="{number(bound)}"}} {running}')
            out.append(f'{PREFIX}{name}_bucket{{{label},le="+Inf"}} {total}')
            out.append(f"{PREFIX}{name}_sum{{{label}}} {number(seconds)}")
            out.append(f"{PREFIX}{name}_count{{{label}}} {total}")

    @staticmethod
    def _render_gauge(out: list[str], gauge: Gauge) -> None:
        Metrics._head(out, gauge.name, gauge.kind, gauge.help_text)
        try:
            samples = gauge.read()
        except Exception:  # noqa: BLE001 — um gauge que falha (o banco, por exemplo) não derruba as outras métricas
            return
        for value, amount in sorted(samples.items()):
            labels = "" if gauge.label is None else f'{{{gauge.label}="{escape(value)}"}}'
            out.append(f"{PREFIX}{gauge.name}{labels} {number(amount)}")

    @staticmethod
    def _head(out: list[str], name: str, kind: str, help_text: str) -> None:
        out.append(f"# HELP {PREFIX}{name} {help_text}")
        out.append(f"# TYPE {PREFIX}{name} {kind}")


class Gauge:
    """Uma série lida na hora (gauge ou contador): o nome, o rótulo (se tiver) e a função que lê as amostras."""

    def __init__(
        self,
        name: str,
        help_text: str,
        label: str | None,
        read: Callable[[], Mapping[str, float]],
        kind: str = "gauge",
    ) -> None:
        self.kind = kind
        self.name = name
        self.help_text = help_text
        self.label = label
        self.read = read


def _single(value: float | None) -> dict[str, float]:
    return {} if value is None else {"": value}


def _frozen(data: dict[str, Histogram]) -> dict[str, tuple[list[int], int, float]]:
    return {key: (list(h.counts), h.total, h.sum) for key, h in data.items()}
