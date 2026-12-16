"""Quando a chave do LLM viajaria sem criptografia: http fora da própria máquina, com chave definida."""

import pytest

from devaneio.llm import LlmConfig

KEY = "sk-CANARIO-9f3a7c1d"


def config(base_url, api_key=KEY):
    return LlmConfig(base_url=base_url, model="m", api_key=api_key)


@pytest.mark.parametrize(
    "base_url",
    [
        "http://llm.example.com/v1",
        "http://llm.example.com:8080/v1",
        "http://192.168.0.20:11434/v1",  # rede de casa também é "fora da máquina"
        "http://localhost.example.com/v1",  # parece localhost, mas não é
        "http://user.localhost.evil.example/v1",
    ],
)
def test_http_outside_this_machine_with_a_key_is_flagged(base_url):
    assert config(base_url).key_in_clear is True


@pytest.mark.parametrize(
    "base_url",
    [
        "https://api.openai.com/v1",
        "HTTPS://api.openai.com/v1",
        "http://localhost:11434/v1",
        "http://LOCALHOST:11434/v1",
        "http://127.0.0.1:11434/v1",
        "http://127.1.2.3:11434/v1",
        "http://[::1]:11434/v1",
        "http://[::ffff:127.0.0.1]:11434/v1",  # loopback IPv4 escrito em IPv6
        "http://ollama.localhost:11434/v1",
    ],
)
def test_https_and_this_machine_are_not_flagged(base_url):
    assert config(base_url).key_in_clear is False


def test_without_a_key_nothing_is_sent_so_nothing_is_flagged():
    assert config("http://llm.example.com/v1", api_key=None).key_in_clear is False


def test_the_warning_names_the_server_and_never_the_key():
    warning = config("http://llm.example.com:8080/v1").clear_key_warning
    assert warning is not None
    assert "llm.example.com:8080" in warning
    assert KEY not in warning
    assert config("https://llm.example.com/v1").clear_key_warning is None


def test_the_warning_does_not_echo_credentials_in_the_url():
    warning = config("http://usuario:segredo@llm.example.com/v1").clear_key_warning
    assert warning is not None
    assert "segredo" not in warning
    assert "usuario" not in warning


@pytest.mark.parametrize("base_url", ["HTTP://LLM.Example.COM/v1", "http://[2001:db8::1]:8080/v1"])
def test_case_and_public_ipv6_do_not_hide_a_key_in_the_clear(base_url):
    assert config(base_url).key_in_clear is True


def test_a_trailing_dot_on_localhost_is_still_this_machine():
    assert config("http://localhost./v1").key_in_clear is False


def test_the_warning_shows_the_ipv6_host_and_port_without_the_path():
    warning = config("http://[2001:db8::1]:8080/v1/secreto").clear_key_warning
    assert warning is not None
    assert "[2001:db8::1]:8080" in warning
    assert "/v1/secreto" not in warning


@pytest.mark.parametrize("raw_key", ["", "   "])
def test_an_empty_key_in_the_environment_means_no_key_and_no_warning(raw_key):
    env = {
        "DEVANEIO_LLM_BASE_URL": "http://llm.example.com/v1",
        "DEVANEIO_LLM_MODEL": "m",
        "DEVANEIO_LLM_API_KEY": raw_key,
    }
    loaded = LlmConfig.from_env(env)
    assert loaded is not None
    assert loaded.api_key is None
    assert loaded.clear_key_warning is None
