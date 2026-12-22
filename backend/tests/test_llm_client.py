import time

import pytest

from devaneio.llm import LlmConfig, LlmError, OpenAiCompatClient
from fakes import FakeLlmServer, TruncatedChunkedServer, sse

MESSAGES = [{"role": "user", "content": "oi"}]


def client_for(server, **kw):
    return OpenAiCompatClient(LlmConfig(base_url=server.base_url, model="m-teste", **kw))


# --- configuração -------------------------------------------------------------


def test_config_from_env_requires_url_and_model():
    assert LlmConfig.from_env({}) is None
    assert LlmConfig.from_env({"DEVANEIO_LLM_BASE_URL": "http://x/v1"}) is None
    assert LlmConfig.from_env({"DEVANEIO_LLM_MODEL": "m"}) is None


def test_config_from_env_full_and_defaults():
    cfg = LlmConfig.from_env(
        {
            "DEVANEIO_LLM_BASE_URL": " http://localhost:11434/v1 ",
            "DEVANEIO_LLM_MODEL": "llama",
            "DEVANEIO_LLM_API_KEY": "segredo-123",
            "DEVANEIO_LLM_TIMEOUT": "12.5",
        }
    )
    assert (cfg.base_url, cfg.model, cfg.timeout, cfg.host) == (
        "http://localhost:11434/v1",
        "llama",
        12.5,
        "localhost:11434",
    )
    local = LlmConfig.from_env({"DEVANEIO_LLM_BASE_URL": "http://l/v1", "DEVANEIO_LLM_MODEL": "m"})
    assert local.api_key is None
    assert local.timeout == 60.0


def test_config_hides_the_key_in_repr():
    cfg = LlmConfig(base_url="http://x/v1", model="m", api_key="segredo-123")
    assert "segredo-123" not in repr(cfg)
    assert "segredo-123" not in str(cfg)


@pytest.mark.parametrize(
    ("env", "fragment"),
    [
        ({"DEVANEIO_LLM_BASE_URL": "ftp://x", "DEVANEIO_LLM_MODEL": "m"}, "inválida"),
        ({"DEVANEIO_LLM_BASE_URL": "localhost:1234", "DEVANEIO_LLM_MODEL": "m"}, "inválida"),
        (
            {
                "DEVANEIO_LLM_BASE_URL": "http://x",
                "DEVANEIO_LLM_MODEL": "m",
                "DEVANEIO_LLM_TIMEOUT": "abc",
            },
            "não é número",
        ),
        (
            {
                "DEVANEIO_LLM_BASE_URL": "http://x",
                "DEVANEIO_LLM_MODEL": "m",
                "DEVANEIO_LLM_TIMEOUT": "0",
            },
            "positivo",
        ),
    ],
)
def test_config_rejects_malformed_values(env, fragment):
    with pytest.raises(LlmError, match=fragment):
        LlmConfig.from_env(env)


# --- cliente ------------------------------------------------------------------


def test_complete_posts_chat_completions_and_returns_content():
    with FakeLlmServer(lambda _body: (200, "olá, aventureiro")) as server:
        out = client_for(server, api_key="k-1").complete(MESSAGES, temperature=0.3)
    assert out == "olá, aventureiro"
    request = server.requests[0]
    assert request["path"] == "/v1/chat/completions"
    assert request["authorization"] == "Bearer k-1"
    assert request["json"] == {"model": "m-teste", "messages": MESSAGES, "temperature": 0.3}


def test_no_authorization_header_without_a_key():
    with FakeLlmServer(lambda _body: (200, "ok")) as server:
        client_for(server).complete(MESSAGES)
    assert server.requests[0]["authorization"] is None


def test_json_mode_asks_for_json_object():
    with FakeLlmServer(lambda _body: (200, "{}")) as server:
        client_for(server).complete(MESSAGES, json_mode=True)
    assert server.requests[0]["json"]["response_format"] == {"type": "json_object"}


def test_json_mode_is_retried_without_the_field_when_the_server_refuses_it():
    def respond(body):
        return (
            (400, {"error": "response_format não suportado"})
            if "response_format" in body
            else (200, "{}")
        )

    with FakeLlmServer(respond) as server:
        out = client_for(server).complete(MESSAGES, json_mode=True)
    assert out == "{}"
    assert len(server.requests) == 2
    assert "response_format" not in server.requests[1]["json"]


def test_http_errors_become_llm_errors_with_status_and_detail():
    with (
        FakeLlmServer(lambda _body: (401, {"error": "chave invalida"})) as server,
        pytest.raises(LlmError, match=r"HTTP 401.*chave invalida"),
    ):
        client_for(server).complete(MESSAGES)
    with (
        FakeLlmServer(lambda _body: (500, b"falha interna")) as server,
        pytest.raises(LlmError, match="HTTP 500: falha interna"),
    ):
        client_for(server).complete(MESSAGES, json_mode=True)  # 500 não dispara o retry
    assert len(server.requests) == 1


@pytest.mark.parametrize(
    ("payload", "fragment"),
    [
        (b"isto nao e json", "fora do formato"),
        ({"choices": []}, "fora do formato"),
        ({"choices": [{"message": {"content": None}}]}, "resposta vazia"),
        ("   ", "resposta vazia"),
    ],
)
def test_malformed_or_empty_responses(payload, fragment):
    with (
        FakeLlmServer(lambda _body: (200, payload)) as server,
        pytest.raises(LlmError, match=fragment),
    ):
        client_for(server).complete(MESSAGES)


def test_connection_refused():
    with FakeLlmServer(lambda _body: (200, "x")) as server:
        dead = server.base_url
    with pytest.raises(LlmError, match="falha de conexão"):
        OpenAiCompatClient(LlmConfig(base_url=dead, model="m", timeout=2)).complete(MESSAGES)


def test_timeout():
    def slow(body):
        time.sleep(1.0)
        return 200, "tarde demais"

    with FakeLlmServer(slow) as server, pytest.raises(LlmError, match="falha de conexão"):
        client_for(server, timeout=0.3).complete(MESSAGES)


# --- streaming ----------------------------------------------------------------


def stream_from(respond):
    deltas: list[str] = []
    with FakeLlmServer(respond) as server:
        out = client_for(server).stream(MESSAGES, on_text=deltas.append)
    return out, deltas, server.requests


def test_stream_delivers_each_delta_and_returns_the_whole_text():
    out, deltas, requests = stream_from(lambda _body: (200, sse("A névoa ", "sobe.")))
    assert deltas == ["A névoa ", "sobe."]
    assert out == "A névoa sobe."
    assert requests[0]["json"]["stream"] is True


def test_stream_falls_back_when_the_server_ignores_it():
    out, deltas, _ = stream_from(lambda _body: (200, "resposta inteira"))
    assert out == "resposta inteira"
    assert deltas == []


def test_stream_falls_back_when_the_server_refuses_it():
    def respond(body):
        return (400, {"error": "sem stream"}) if body.get("stream") else (200, "inteira")

    out, deltas, requests = stream_from(respond)
    assert out == "inteira"
    assert deltas == []
    assert "stream" not in requests[1]["json"]


def test_stream_cut_before_the_end_is_an_error():
    with pytest.raises(LlmError, match="interrompida"):
        stream_from(lambda _body: (200, sse("metade", done=False)))


def test_stream_longer_than_the_limit_is_an_error():
    with pytest.raises(LlmError, match="longa demais"):
        stream_from(lambda _body: (200, sse("x" * 30_000)))


def test_stream_ends_at_the_finish_reason_without_the_done_mark():
    body = b'data: {"choices": [{"delta": {"content": "fim"}, "finish_reason": "stop"}]}\n\n'
    out, deltas, _ = stream_from(lambda _body: (200, body))
    assert out == "fim"
    assert deltas == ["fim"]


@pytest.mark.parametrize(
    "event",
    ["não é json", '{"sem": "choices"}', "[1]"],
)
def test_a_broken_stream_event_is_an_error(event):
    with pytest.raises(LlmError, match="fora do formato"):
        stream_from(lambda _body: (200, f"data: {event}\n\n".encode()))


@pytest.mark.parametrize(
    "event", ['{"choices": []}', '{"choices": [{"delta": null}]}'], ids=["só uso", "delta nulo"]
)
def test_a_stream_event_without_text_is_skipped(event):
    body = f"data: {event}\n\n".encode() + sse("fim")
    out, deltas, _ = stream_from(lambda _body: (200, body))
    assert out == "fim"
    assert deltas == ["fim"]


def test_what_comes_after_the_finish_reason_is_ignored():
    end = b'data: {"choices": [{"delta": {"content": "fim"}, "finish_reason": "stop"}]}\n\n'
    out, deltas, _ = stream_from(lambda _body: (200, end + sse(" sobra")))
    assert out == "fim"
    assert deltas == ["fim"]


def test_a_stream_past_its_total_deadline_is_an_error(monkeypatch):
    monkeypatch.setattr("devaneio.llm.client.STREAM_TIMEOUTS", -1)  # prazo já vencido
    with pytest.raises(LlmError, match="demorou demais"):
        stream_from(lambda _body: (200, sse("tarde")))


def test_a_stream_line_without_end_is_an_error():
    with pytest.raises(LlmError, match="longa demais"):
        stream_from(lambda _body: (200, b"data: " + b"x" * 200_000))


def test_a_stream_piece_that_is_not_text_is_an_error():
    body = b'data: {"choices": [{"delta": {"content": 7}}]}\n\n'
    with pytest.raises(LlmError, match="fora do formato"):
        stream_from(lambda _body: (200, body))


def test_a_stream_without_text_is_an_error():
    with pytest.raises(LlmError, match="vazia"):
        stream_from(lambda _body: (200, sse("  ")))


def test_a_server_error_on_stream_is_not_retried_without_it():
    with (
        FakeLlmServer(lambda _body: (500, "caiu")) as server,
        pytest.raises(LlmError, match="HTTP 500"),
    ):
        client_for(server).stream(MESSAGES, on_text=lambda _text: None)
    assert len(server.requests) == 1


@pytest.mark.parametrize("missing", [0, 100], ids=["entre pedaços", "no meio de um pedaço"])
def test_a_chunked_connection_dropped_midway_is_an_llm_error(missing):
    """Servidores reais mandam o streaming em ``chunked``; a queda não pode escapar como outra exceção."""
    deltas: list[str] = []
    with TruncatedChunkedServer(sse("Metade. ", done=False), missing=missing) as server:
        client = client_for(server)
        with pytest.raises(LlmError):
            client.stream(MESSAGES, on_text=deltas.append)
    assert deltas == ["Metade. "]
