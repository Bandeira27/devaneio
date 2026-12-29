"""Copiloto do anfitrião: só ele pergunta e lê, o contexto é a campanha inteira e nada muda no jogo."""

import json
import threading
from itertools import count

import pytest
from pydantic import ValidationError

from conftest import CAMPAIGN_PATH, make_storage, open_for_play, table_text
from devaneio.llm import LlmConfig
from devaneio.server import ApiFailure, Catalog, TableService
from devaneio.server.metrics import Metrics
from devaneio.server.models import CommandRequest, CopilotRequest, CreateTableRequest, JoinRequest
from fakes import FakeLlmServer
from prometheus_text import value

TOKENS = count(1)
COPILOT_MARK = "copiloto do anfitrião"


class Script:
    def __init__(self):
        self.answer = "Sugestão: leve o grupo à floresta.\n\n- cuidado com o [segredo]."
        self.status = 200
        self.before_reply = None
        self.requests = []

    def respond(self, body):
        self.requests.append(body)
        system = body["messages"][0]["content"]
        if COPILOT_MARK in system:
            if self.before_reply:
                self.before_reply()
            if self.status != 200:
                return self.status, "falhou por dentro"
            return 200, self.answer
        return 200, '{"actions": [], "say": ""}'

    def copilot_calls(self):
        return [r for r in self.requests if COPILOT_MARK in r["messages"][0]["content"]]


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


@pytest.fixture
def script():
    return Script()


@pytest.fixture
def llm(script):
    with FakeLlmServer(script.respond) as server:
        yield server


@pytest.fixture
def clock():
    return Clock()


def make_service(tmp_path, llm, clock, *, cooldown=0, with_llm=True, metrics=None):
    config = LlmConfig(base_url=llm.base_url, model="m-teste", api_key="chave-secreta")
    return TableService(
        Catalog(CAMPAIGN_PATH.parent),
        make_storage(tmp_path / "mesas", max_tables=4, clock=clock, metrics=metrics),
        llm=config if with_llm else None,
        say_cooldown=0,
        copilot_cooldown=cooldown,
        token_source=lambda: f"token-{next(TOKENS)}",
        invite_source=lambda: "convite",
    )


class Desk:
    def __init__(self, service):
        self.service = service
        created = service.create_table(
            CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7)
        )
        open_for_play(service, created.table_id)
        self.id, self.host = created.table_id, created.host_token
        joined = service.join_table(self.id, JoinRequest(invite_code="convite", name="Bia"))
        self.player = joined.token

    def ask(self, token, text="e agora?"):
        return self.service.copilot(self.id, token, CopilotRequest(text=text))

    def refused(self, token, text="e agora?"):
        with pytest.raises(ApiFailure) as info:
            self.ask(token, text)
        return info.value

    def raw(self):
        return table_text(self.service, self.id)


@pytest.fixture
def desk(tmp_path, llm, clock):
    return Desk(make_service(tmp_path, llm, clock))


def test_the_host_gets_the_answer_as_plain_text(desk, script):
    answer = desk.ask(desk.host)
    assert answer.text == "Sugestão: leve o grupo à floresta.\n\n- cuidado com o [segredo]."
    (call,) = script.copilot_calls()
    assert "response_format" not in call  # texto livre, não JSON
    assert "PERGUNTA DO ANFITRIÃO\ne agora?" in call["messages"][1]["content"]


def test_the_prompt_has_the_whole_campaign_with_what_players_never_get(desk, script):
    desk.ask(desk.host)
    sent = script.copilot_calls()[0]["messages"][1]["content"]
    assert "Irmão Vael é o líder do culto." in sent  # fato oculto
    assert "Culto da Sombra" in sent  # facção
    assert '"estado":"pending"' in sent  # marco pendente
    assert "Irmão Vael tiver caído" in sent  # com as condições dele, em frase


def test_a_regular_player_cannot_consult_it_and_nothing_is_sent(desk, script):
    refused = desk.refused(desk.player)
    assert (refused.status, refused.code) == (403, "forbidden")
    assert script.requests == []


def test_auth_errors_come_before_anything_else(desk, script):
    assert desk.refused("token-errado").status == 401
    assert desk.refused(None).status == 401
    with pytest.raises(ApiFailure) as info:
        desk.service.copilot("0" * 16, desk.host, CopilotRequest(text="oi"))
    assert info.value.status == 404
    assert script.requests == []


def test_a_table_without_llm_refuses(tmp_path, llm, clock):
    desk = Desk(make_service(tmp_path, llm, clock, with_llm=False))
    refused = desk.refused(desk.host)
    assert (refused.status, refused.code) == (409, "llm_disabled")


def test_the_answer_never_reaches_the_table(desk, script):
    revision = desk.service.get_table(desk.id, desk.player).revision
    before = desk.raw()
    answer = desk.ask(desk.host)
    assert desk.raw() == before  # nada gravado
    assert answer.text not in desk.raw()
    for token in (desk.host, desk.player):
        view = desk.service.get_events(desk.id, token, 0)
        assert view.revision == revision
        assert view.talk == []  # o mural é de todos
        assert answer.text not in "".join(e.text + (e.narration or "") for e in view.events)


def test_the_question_is_not_recorded(desk):
    desk.ask(desk.host, "pergunta-que-nao-pode-ficar-registrada")
    assert "pergunta-que-nao-pode-ficar-registrada" not in desk.raw()


def test_the_answer_is_cleaned_for_the_hosts_screen(desk, script):
    script.answer = "oi\x1b[31m vermelho\u202e invertido\n\n\n\nfim"
    assert desk.ask(desk.host).text == "oi[31m vermelho invertido\n\nfim"


def test_an_llm_failure_is_a_generic_502_without_provider_detail(desk, script, capsys):
    script.status = 500
    refused = desk.refused(desk.host)
    assert (refused.status, refused.code) == (502, "llm_unavailable")
    assert "falhou por dentro" not in refused.message
    assert "chave-secreta" not in refused.message
    assert "llm:" in capsys.readouterr().err


def test_an_empty_answer_is_a_502_too(desk, script):
    script.answer = "\x1b \n"
    assert desk.refused(desk.host).status == 502


def test_only_one_consultation_at_a_time(desk, script):
    seen = []

    def interrupt():
        seen.append(desk.refused(desk.host))

    script.before_reply = interrupt
    assert desk.ask(desk.host).text
    (nested,) = seen
    assert (nested.status, nested.code) == (409, "copilot_busy")
    script.before_reply = None
    assert desk.ask(desk.host).text  # a vaga voltou


def test_the_copilot_seat_is_independent_from_the_free_text_seat(desk):
    storage = desk.service.storage
    assert storage.enter_slot(desk.id, "say")
    assert storage.enter_slot(desk.id, "copilot")
    assert not storage.enter_slot(desk.id, "copilot")
    storage.leave_slot(desk.id, "copilot")
    assert not storage.enter_slot(desk.id, "say")  # a do /say continua ocupada
    storage.leave_slot(desk.id, "say")


def test_the_interval_between_consultations_counts_even_on_failure(tmp_path, llm, clock, script):
    desk = Desk(make_service(tmp_path, llm, clock, cooldown=30))
    script.status = 500
    assert desk.refused(desk.host).status == 502
    limited = desk.refused(desk.host)
    assert (limited.status, limited.code) == (429, "copilot_rate_limited")
    assert "30 s" in limited.message
    clock.now += 29
    assert desk.refused(desk.host).status == 429
    clock.now += 2
    script.status = 200
    assert desk.ask(desk.host).text


def test_a_consultation_does_not_block_the_players_commands(desk, script):
    done = threading.Event()

    def during():
        revision = desk.service.get_table(desk.id, desk.player).revision
        desk.service.run_command(
            desk.id, desk.player, CommandRequest(line='entrar bia "Bia"', revision=revision)
        )
        done.set()

    script.before_reply = during
    desk.ask(desk.host)
    assert done.is_set()


def test_the_request_body_is_validated():
    with pytest.raises(ValidationError, match="text"):
        CopilotRequest(text="x" * 501)
    with pytest.raises(ValidationError, match="text"):
        CopilotRequest(text="a\x07b")
    assert json.loads(CopilotRequest(text="oi").model_dump_json()) == {"text": "oi"}


def test_the_provider_detail_in_the_log_is_one_clean_line(desk, script, capsys):
    script.status = 500
    desk.refused(desk.host)
    err = capsys.readouterr().err
    assert "\x1b" not in err
    assert err.count("llm:") == 1


def test_a_token_from_another_table_is_refused_and_nothing_is_sent(desk, script):
    other = desk.service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Caio", seed=7)
    )
    open_for_play(desk.service, other.table_id)
    refused = desk.refused(other.host_token)
    assert (refused.status, refused.code) == (401, "unauthorized")
    assert script.requests == []


def test_the_seat_is_returned_when_the_llm_server_is_unreachable(tmp_path, llm, clock):
    config = LlmConfig(base_url="http://127.0.0.1:9/v1", model="m")
    service = TableService(
        Catalog(CAMPAIGN_PATH.parent),
        make_storage(tmp_path / "mesas", max_tables=4, clock=clock),
        llm=config,
        copilot_cooldown=0,
        token_source=lambda: f"token-{next(TOKENS)}",
        invite_source=lambda: "convite",
    )
    desk = Desk(service)
    assert desk.refused(desk.host).status == 502
    assert service.storage.enter_slot(desk.id, "copilot")  # a vaga voltou
    service.storage.leave_slot(desk.id, "copilot")


def test_the_seat_is_returned_even_on_an_unexpected_error(desk, monkeypatch):
    def boom(_config):
        raise RuntimeError("inesperado")

    monkeypatch.setattr("devaneio.server.copilot.connect_llm", boom)
    with pytest.raises(RuntimeError):
        desk.ask(desk.host)
    assert desk.service.storage.enter_slot(desk.id, "copilot")
    desk.service.storage.leave_slot(desk.id, "copilot")


def test_with_zero_interval_consecutive_consultations_pass(desk, script):
    assert desk.ask(desk.host).text
    assert desk.ask(desk.host).text
    assert len(script.copilot_calls()) == 2


def test_a_rejected_consultation_by_a_player_does_not_start_the_interval(
    tmp_path, llm, clock, script
):
    desk = Desk(make_service(tmp_path, llm, clock, cooldown=30))
    assert desk.refused(desk.player).status == 403
    assert desk.ask(desk.host).text  # o anfitrião não foi limitado pela recusa do jogador


def test_a_campaign_too_big_for_the_copilot_is_a_clear_422(desk, script, monkeypatch):
    monkeypatch.setattr("devaneio.llm.copilot.MAX_CONTEXT_CHARS", 500)
    refused = desk.refused(desk.host)
    assert (refused.status, refused.code) == (422, "context_too_large")
    assert script.requests == []  # nem chegou ao LLM
    monkeypatch.setattr("devaneio.llm.copilot.MAX_CONTEXT_CHARS", 60_000)
    assert desk.ask(desk.host).text  # e a vaga foi devolvida


def test_the_default_interval_is_five_seconds(tmp_path, llm, clock):
    config = LlmConfig(base_url=llm.base_url, model="m-teste")
    service = TableService(  # sem copilot_cooldown: vale o padrão
        Catalog(CAMPAIGN_PATH.parent),
        make_storage(tmp_path / "mesas", max_tables=4, clock=clock),
        llm=config,
        token_source=lambda: f"token-{next(TOKENS)}",
        invite_source=lambda: "convite",
    )
    desk = Desk(service)
    assert desk.ask(desk.host).text
    assert desk.refused(desk.host).code == "copilot_rate_limited"
    clock.now += 5
    assert desk.ask(desk.host).text


def test_the_metrics_see_a_copilot_answer_and_an_llm_failure(tmp_path, llm, clock, script):
    metrics = Metrics(version="1", commit="x")
    desk = Desk(make_service(tmp_path, llm, clock, metrics=metrics))
    desk.ask(desk.host)
    script.status = 500
    assert desk.refused(desk.host).code == "llm_unavailable"
    text = metrics.render()
    assert value(text, "devaneio_llm_requests_total", kind="copilot", result="ok") == 1
    assert value(text, "devaneio_llm_requests_total", kind="copilot", result="error") == 1
    assert value(text, "devaneio_llm_request_duration_seconds_count", kind="copilot") == 2
