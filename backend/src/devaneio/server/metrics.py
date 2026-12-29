"""O registro das métricas do servidor, no formato texto do Prometheus.

Contadores e histogramas em memória, da ``prometheus-client``, que zeram quando o servidor reinicia (o consumidor
trata isso com ``rate()``). Todo rótulo vem de um conjunto fechado: a rota é o padrão da tabela de rotas, nunca o
caminho real, e nada de mesa, jogador ou conta entra aqui.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping

from prometheus_client import (
    CollectorRegistry,
    Counter,
    Gauge,
    Histogram,
    disable_created_metrics,
    generate_latest,
)
from prometheus_client.core import CounterMetricFamily, GaugeMetricFamily
from prometheus_client.registry import Collector

HTTP_BUCKETS: tuple[float, ...] = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10)
LLM_BUCKETS: tuple[float, ...] = (0.5, 1, 2, 5, 10, 20, 30, 60)
KNOWN_METHODS = frozenset({"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"})
NAMESPACE = "devaneio"

# Vale para o processo todo (não há opção por registro); sem ela, contadores e histogramas ganham ``_created``.
# O mypy reclama porque a biblioteca não anotou esta função.
disable_created_metrics()  # type: ignore[no-untyped-call]


def status_class(status: int) -> str:
    """A classe do status: ``2xx``, ``3xx``, ``4xx`` ou ``5xx`` (o que sai disso vira ``5xx``)."""
    return f"{min(max(status // 100, 2), 5)}xx"


class Metrics:
    """Os contadores, gauges e histogramas do servidor, com a saída em texto do Prometheus.

    Cada instância tem o seu registro, e não o global da biblioteca: dois servidores no mesmo processo não se misturam
    e as métricas padrão do Python não aparecem.
    """

    def __init__(self, *, version: str, commit: str) -> None:
        self._registry = CollectorRegistry()
        self._requests = Counter(
            "http_requests_total",
            "Pedidos HTTP atendidos.",
            ("route", "method", "status_class"),
            namespace=NAMESPACE,
            registry=self._registry,
        )
        self._durations = Histogram(
            "http_request_duration_seconds",
            "Duração dos pedidos HTTP, em segundos.",
            ("route",),
            namespace=NAMESPACE,
            registry=self._registry,
            buckets=HTTP_BUCKETS,
        )
        self._connections_open = Gauge(
            "http_connections_open",
            "Conexões abertas agora.",
            namespace=NAMESPACE,
            registry=self._registry,
        )
        self._connections_rejected = Counter(
            "http_connections_rejected_total",
            "Conexões recusadas com 503 por falta de vaga.",
            namespace=NAMESPACE,
            registry=self._registry,
        )
        self._llm_requests = Counter(
            "llm_requests_total",
            "Pedidos ao mestre (LLM), por resultado.",
            ("kind", "result"),
            namespace=NAMESPACE,
            registry=self._registry,
        )
        self._llm_durations = Histogram(
            "llm_request_duration_seconds",
            "Duração das chamadas ao LLM, em segundos.",
            ("kind",),
            namespace=NAMESPACE,
            registry=self._registry,
            buckets=LLM_BUCKETS,
        )
        Gauge(
            "build_info",
            "Versão e commit do servidor (valor sempre 1).",
            ("version", "commit"),
            namespace=NAMESPACE,
            registry=self._registry,
        ).labels(version=version, commit=commit).set(1)

    def observe_request(self, route: str, method: str, status: int, seconds: float) -> None:
        """Conta um pedido atendido: ``route`` é o padrão da rota, nunca o caminho real."""
        method = method if method in KNOWN_METHODS else "OTHER"
        self._requests.labels(route=route, method=method, status_class=status_class(status)).inc()
        self._durations.labels(route=route).observe(seconds)

    def observe_llm(self, kind: str, result: str, seconds: float) -> None:
        """Conta uma chamada que chegou ao LLM (``result``: ``ok`` ou ``error``) e a sua duração."""
        self._llm_requests.labels(kind=kind, result=result).inc()
        self._llm_durations.labels(kind=kind).observe(seconds)

    def observe_llm_limited(self, kind: str) -> None:
        """Conta um pedido que o portão recusou (intervalo, vaga ocupada ou teto do dia): nem chegou ao LLM."""
        self._llm_requests.labels(kind=kind, result="limited").inc()

    def add_gauge(self, name: str, help_text: str, read: Callable[[], float | None]) -> None:
        """Registra um gauge lido na hora de montar o texto; ``None`` deixa o gauge sem amostra."""
        self._registry.register(
            _Source(lambda: GaugeMetricFamily(_full(name), help_text, labels=()), _single(read))
        )

    def add_counter(self, name: str, help_text: str, read: Callable[[], float | None]) -> None:
        """Registra um contador que vive fora do registro e é lido na hora de montar o texto."""
        self._registry.register(
            _Source(lambda: CounterMetricFamily(_full(name), help_text, labels=()), _single(read))
        )

    def add_labelled_gauge(
        self, name: str, help_text: str, label: str, read: Callable[[], Mapping[str, float]]
    ) -> None:
        """Registra um gauge com uma amostra por valor do rótulo ``label``, lido na hora de montar o texto."""
        self._registry.register(
            _Source(
                lambda: GaugeMetricFamily(_full(name), help_text, labels=(label,)),
                lambda: {(value,): amount for value, amount in read().items()},
            )
        )

    def connection_opened(self) -> None:
        """Uma conexão foi aceita e ocupa uma vaga."""
        self._connections_open.inc()

    def connection_closed(self) -> None:
        """Uma conexão aceita terminou e devolveu a vaga."""
        self._connections_open.dec()

    def connection_rejected(self) -> None:
        """Uma conexão foi recusada com 503 porque o teto de conexões estava cheio."""
        self._connections_rejected.inc()

    def render(self) -> str:
        """O texto do Prometheus (versão 0.0.4) com todas as métricas, cada uma lida neste momento."""
        return generate_latest(self._registry).decode()


type _Family = GaugeMetricFamily | CounterMetricFamily
type _Samples = Mapping[tuple[str, ...], float]


class _Source(Collector):
    """Uma série lida na hora: ``family`` cria a família vazia e ``read`` devolve as amostras por valores de rótulo."""

    def __init__(self, family: Callable[[], _Family], read: Callable[[], _Samples]) -> None:
        self._family = family
        self._read = read

    def describe(self) -> Iterable[_Family]:
        """A família sem amostras: o registro confere o nome sem ler a fonte."""
        return [self._family()]

    def collect(self) -> Iterable[_Family]:
        """A família com as amostras de agora, ou só com o cabeçalho se a fonte falhar."""
        family = self._family()
        try:
            samples = self._read()
        except Exception:  # noqa: BLE001 — um gauge que falha (o banco, por exemplo) não derruba as outras métricas
            return [family]
        for labels, amount in samples.items():
            family.add_metric(labels, amount)
        return [family]


def _full(name: str) -> str:
    return f"{NAMESPACE}_{name}"


def _single(read: Callable[[], float | None]) -> Callable[[], _Samples]:
    def samples() -> _Samples:
        value = read()
        return {} if value is None else {(): value}

    return samples
