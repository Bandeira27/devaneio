"""O cliente LLM diante de um servidor hostil ou quebrado: tamanho, prazo total e o que vai para o erro."""

import time

import pytest

from devaneio.llm import LlmConfig, LlmError
from devaneio.llm import client as client_module
from devaneio.llm.client import OpenAiCompatClient
from fakes import FakeLlmServer

KEY = "chave-secreta-de-teste"
MESSAGES = [{"role": "user", "content": "oi"}]


def failure(respond, *, timeout=5.0):
    with FakeLlmServer(respond) as server:
        config = LlmConfig(server.base_url, "m", api_key=KEY, timeout=timeout)
        with pytest.raises(LlmError) as caught:
            OpenAiCompatClient(config).complete(MESSAGES)
    return str(caught.value)


@pytest.mark.parametrize(
    "echo",
    [
        f"Authorization: Bearer {KEY}",
        f"{'x' * 180} {KEY}",  # a chave na borda do corte
        f"{KEY[:5]}\u200b{KEY[5:]}",  # um invisível no meio, que a limpeza tiraria
    ],
)
def test_an_error_that_echoes_the_key_does_not_carry_it(echo):
    message = failure(lambda _: (500, echo.encode()))

    assert KEY[:8] not in message
    assert "HTTP 500" in message


def test_an_error_detail_has_no_terminal_control_characters():
    message = failure(lambda _: (500, b"\x1b[2J\x1b]0;forjado\x07 falhou"))

    assert message.isprintable()
    assert "falhou" in message


def test_a_response_above_the_size_limit_is_refused(monkeypatch):
    monkeypatch.setattr(client_module, "MAX_RESPONSE_BYTES", 1000)

    assert "longa demais" in failure(lambda _: (200, "a" * 2000))


def test_a_whole_response_has_a_total_deadline(monkeypatch):
    """O prazo do socket vale por leitura; o total não depende de o servidor terminar."""
    clock = iter([0.0, 1000.0])
    monkeypatch.setattr(client_module.time, "monotonic", lambda: next(clock, 1000.0))
    started = time.perf_counter()

    assert "demorou demais" in failure(lambda _: (200, "tudo certo"))
    assert time.perf_counter() - started < 5
