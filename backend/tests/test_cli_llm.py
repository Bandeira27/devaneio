import json
import os
import subprocess
import sys

from conftest import CAMPAIGN_PATH
from devaneio.engine import add_character, initial_state
from devaneio.game import format_output
from devaneio.llm import LlmError
from devaneio.narration import Narrator, load_builtin_pack
from fakes import FakeLlmServer, ScriptedClient, sse

KEY = "chave-de-teste-123"
PROPOSAL = json.dumps(
    {"actions": [{"kind": "move", "to": "floresta"}], "say": "Seguindo pela trilha."}
)


def respond(body):
    """Proposta para o prompt do mestre; prosa para o do narrador."""
    system = body["messages"][0]["content"]
    if "APENAS com um objeto JSON" in system:
        return 200, PROPOSAL
    return 200, "A trilha se abre diante do grupo."


def make_save(tmp_path):
    save = tmp_path / "partida.json"
    subprocess.run(
        [
            sys.executable,
            "-m",
            "devaneio.cli",
            "nova",
            str(CAMPAIGN_PATH),
            str(save),
            "--seed",
            "3",
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    return save


def play(save, stdin, env_extra, *flags):
    env = {**os.environ, **env_extra}
    return subprocess.run(
        [sys.executable, "-m", "devaneio.cli", "jogar", str(save), *flags],
        input=stdin,
        check=False,
        capture_output=True,
        text=True,
        env=env,
    )


def llm_env(server):
    return {
        "DEVANEIO_LLM_BASE_URL": server.base_url,
        "DEVANEIO_LLM_MODEL": "m-teste",
        "DEVANEIO_LLM_API_KEY": KEY,
    }


def test_free_text_end_to_end(tmp_path):
    save = make_save(tmp_path)
    with FakeLlmServer(respond) as server:
        result = play(save, 'entrar aria "Aria"\nvou até a floresta\nsair\n', llm_env(server))
    out = result.stdout
    assert result.returncode == 0, result.stderr
    assert "m-teste em 127.0.0.1:" in out
    assert "enviado a esse servidor" in out
    assert "Mestre: Seguindo pela trilha." in out
    assert "(ações propostas: ir floresta)" in out
    assert "A trilha se abre diante do grupo." in out
    assert "  [O grupo vai de Vila de Pedra Alta para Floresta Cinzenta.]" in out

    data = json.loads(save.read_text(encoding="utf-8"))
    assert data["state"]["current_location_id"] == "floresta"
    # chegada exige vila + persuadir: mover para a floresta não conclui marco algum; o `ir` é a ação de Aria,
    # então o turno fecha sozinho (diretor e fim do turno), como na mesa
    assert [e["kind"] for e in data["state"]["events"]][-4:] == [
        "character_joined",
        "move",
        "director",
        "turn_end",
    ]
    # a chave só vai no cabeçalho da requisição: nunca para a saída nem para o arquivo
    assert KEY not in out
    assert KEY not in result.stderr
    assert KEY not in save.read_text(encoding="utf-8")
    assert {r["authorization"] for r in server.requests} == {f"Bearer {KEY}"}
    proposals = [
        r
        for r in server.requests
        if "APENAS com um objeto JSON" in r["json"]["messages"][0]["content"]
    ]
    assert len(proposals) == 1
    assert len(server.requests) == 3


def test_a_streamed_narration_is_printed_once(tmp_path):
    save = make_save(tmp_path)
    streamed = sse("A névoa sobe. ", "O grupo avança.")
    with FakeLlmServer(lambda _body: (200, streamed)) as server:
        result = play(save, 'entrar aria "Aria"\nsair\n', llm_env(server))
    assert result.stdout.count("A névoa sobe.") == 1
    assert "A névoa sobe. O grupo avança. \n  [" in result.stdout


def test_known_commands_never_reach_the_llm_for_interpretation(tmp_path):
    save = make_save(tmp_path)
    with FakeLlmServer(respond) as server:
        result = play(save, 'entrar aria "Aria"\nir floresta\nsair\n', llm_env(server))
    assert result.returncode == 0
    prompts = [r["json"]["messages"][0]["content"] for r in server.requests]
    assert not any("APENAS com um objeto JSON" in p for p in prompts)  # só narração
    assert len(server.requests) == 2  # entrar + ir, ambos narrados


def test_narration_failure_falls_back_to_the_grammar(tmp_path):
    save = make_save(tmp_path)

    def flaky(body):
        if "APENAS com um objeto JSON" in body["messages"][0]["content"]:
            return 200, PROPOSAL
        return 500, b"narrador fora do ar"

    with FakeLlmServer(flaky) as server:
        result = play(save, 'entrar aria "Aria"\nvou à floresta\nsair\n', llm_env(server))
    assert "narração por LLM indisponível" in result.stdout
    assert "HTTP 500" in result.stdout
    data = json.loads(save.read_text(encoding="utf-8"))
    assert data["state"]["current_location_id"] == "floresta"  # o jogo seguiu


def test_without_llm_free_text_is_an_unknown_command(tmp_path):
    save = make_save(tmp_path)
    result = play(save, "vou até a floresta\nsair\n", {})
    assert "erro: comando desconhecido 'vou'" in result.stdout
    assert "LLM ligado" not in result.stdout


def test_flag_disables_the_configured_llm(tmp_path):
    save = make_save(tmp_path)
    with FakeLlmServer(respond) as server:
        result = play(save, "vou até a floresta\nsair\n", llm_env(server), "--sem-llm")
    assert "erro: comando desconhecido" in result.stdout
    assert "LLM ligado" not in result.stdout
    assert server.requests == []


def test_malformed_config_is_a_clean_error(tmp_path):
    save = make_save(tmp_path)
    result = play(save, "sair\n", {"DEVANEIO_LLM_BASE_URL": "ftp://x", "DEVANEIO_LLM_MODEL": "m"})
    assert result.returncode == 1
    assert "DEVANEIO_LLM_BASE_URL inválida" in result.stderr


def test_a_key_that_would_travel_in_the_clear_is_warned_at_the_start(tmp_path):
    save = make_save(tmp_path)
    remote = {
        "DEVANEIO_LLM_BASE_URL": "http://llm.example.com/v1",
        "DEVANEIO_LLM_MODEL": "m",
        "DEVANEIO_LLM_API_KEY": KEY,
    }
    result = play(save, "sair\n", remote)
    assert "sem criptografia" in result.stderr
    assert "llm.example.com" in result.stderr
    assert KEY not in result.stderr + result.stdout
    secure = play(save, "sair\n", {**remote, "DEVANEIO_LLM_BASE_URL": "https://llm.example.com/v1"})
    assert "sem criptografia" not in secure.stderr
    with FakeLlmServer(respond) as server:  # http em 127.0.0.1 com chave: a máquina de quem joga
        local = play(save, "sair\n", llm_env(server))
    assert "sem criptografia" not in local.stderr


def one_event(campaign, rules):
    """Uma partida antes e depois de um evento, com o narrador da gramática."""
    before = initial_state(campaign, rules, 1)
    after = add_character(before, campaign, rules, character_id="aria", name="Aria").state
    narrator = Narrator(campaign, rules, load_builtin_pack("pt-br"))
    return before, after, narrator


class NoStreaming(ScriptedClient):
    """Um servidor que ignora o pedido de streaming: devolve tudo de uma vez."""

    def stream(self, messages, **_kwargs):
        return self.complete(messages)


def test_format_output_delivers_the_narration_in_pieces_and_does_not_repeat_it(campaign, rules):
    before, after, narrator = one_event(campaign, rules)
    pieces: list[str] = []
    client = ScriptedClient(["A névoa sobe. ", "Fim."])
    out = format_output(narrator, before, after, "", client, on_piece=pieces.append)
    assert pieces == ["A névoa sobe.", "Fim."]
    assert "A névoa sobe." not in out
    assert out == f"  [{after.events[-1].text}]"


def test_format_output_without_streaming_keeps_the_paragraph(campaign, rules):
    before, after, narrator = one_event(campaign, rules)
    pieces: list[str] = []
    out = format_output(
        narrator, before, after, "", NoStreaming("Inteira."), on_piece=pieces.append
    )
    assert pieces == []
    assert out.startswith("Inteira.\n")


def test_format_output_falls_back_when_the_stream_breaks(campaign, rules):
    before, after, narrator = one_event(campaign, rules)
    pieces: list[str] = []
    client = ScriptedClient(["Metade. ", LlmError("caiu")])
    out = format_output(narrator, before, after, "", client, on_piece=pieces.append)
    assert pieces == ["Metade."]
    assert "narração por LLM indisponível" in out
    assert narrator.narrate(after.events[-1], 0, after).split()[0] in out
