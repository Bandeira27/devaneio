"""Lê o texto das métricas pelo significado (nome, rótulos e valor), sem depender da ordem nem da escrita dos números."""

from prometheus_client.parser import text_string_to_metric_families


def samples(text: str) -> dict[tuple[str, frozenset[tuple[str, str]]], float]:
    """Todas as amostras do texto; o ``le`` é normalizado como o Prometheus 3 faz (``1`` e ``1.0`` são a mesma faixa)."""
    return {
        (sample.name, _key(sample.labels)): sample.value
        for family in text_string_to_metric_families(text)
        for sample in family.samples
    }


def value(text: str, name: str, **labels: str) -> float | None:
    """O valor da série com exatamente estes rótulos, ou ``None`` se ela não existe."""
    return samples(text).get((name, _key(labels)))


def names(text: str) -> set[str]:
    """Os nomes que têm ao menos uma amostra."""
    return {name for name, _ in samples(text)}


def _key(labels: dict[str, str]) -> frozenset[tuple[str, str]]:
    return frozenset(
        (label, str(float(text)) if label == "le" else text) for label, text in labels.items()
    )
