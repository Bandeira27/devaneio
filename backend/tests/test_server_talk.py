"""A conversa com um NPC pelo LLM na mesa: duas chamadas fora do lock e o motor decidindo no fim."""

import json
from itertools import count

import pytest

from conftest import CAMPAIGN_PATH, make_storage, open_for_play
from devaneio.llm import LlmConfig
from devaneio.server import ApiFailure, Catalog, TableService
from devaneio.server.models import (
    CommandRequest,
    ConversationView,
    CreateTableRequest,
    JoinRequest,
    LifecycleRequest,
    TalkRequest,
)
from fakes import FakeLlmServer

TOKENS = count(1)
PICK_MARK = "Escolha, dentre os assuntos"
REPLY_MARK = "Você interpreta um NPC"


class Script:
    """O servidor de LLM falso: a primeira chamada escolhe o tópico, a segunda é a fala do NPC."""

    def __init__(self):
        self.pick = '{"topic": "oficio"}'
        self.reply = "Forjo, moça. Foices e ferraduras."
        self.status = 200
        self.before_reply = None  # chamado no meio da segunda chamada (fora do lock da mesa)
        self.requests = []

    def respond(self, body):
        self.requests.append(body)
        system = body["messages"][0]["content"]
        if self.status != 200:
            return self.status, "falhou"
        if PICK_MARK in system:
            return 200, self.pick
        if self.before_reply:
            self.before_reply()
        return 200, self.reply

    def calls(self, mark):
        return [r for r in self.requests if mark in r["messages"][0]["content"]]


@pytest.fixture
def script():
    return Script()


@pytest.fixture
def llm(script):
    with FakeLlmServer(script.respond) as server:
        yield server


def make_service(tmp_path, llm=None, edit=None):
    """O serviço sobre um catálogo com a campanha de exemplo; ``edit(data)`` a ajusta antes."""
    data = json.loads(CAMPAIGN_PATH.read_text(encoding="utf-8"))
    if edit:
        edit(data)
    catalog = tmp_path / "campanhas"
    catalog.mkdir()
    (catalog / "sombra-do-vale.json").write_text(json.dumps(data), encoding="utf-8")
    config = (
        LlmConfig(base_url=llm.base_url, model="m-teste", api_key="chave-secreta") if llm else None
    )
    return TableService(
        Catalog(catalog),
        make_storage(tmp_path / "mesas", max_tables=10),
        llm=config,
        say_cooldown=0,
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

    def player(self, name):
        joined = self.service.join_table(self.id, JoinRequest(invite_code="convite", name=name))
        self.cmd(joined.token, f'entrar {name.lower()} "{name}"')
        return joined.token

    def revision(self, token):
        return self.service.get_table(self.id, token).revision

    def cmd(self, token, line):
        request = CommandRequest(line=line, revision=self.revision(token))
        return self.service.run_command(self.id, token, request)

    def talk(self, token, text="Fale do seu ofício", *, npc="ferreiro", revision=None, who=None):
        if revision is None:
            revision = self.revision(token)
        request = TalkRequest(npc=npc, text=text, revision=revision, character=who)
        return self.service.talk(self.id, token, request)

    def refused(self, token, *args, **kwargs):
        with pytest.raises(ApiFailure) as info:
            self.talk(token, *args, **kwargs)
        return info.value

    def conversation(self, token, npc="ferreiro") -> ConversationView:
        return self.service.get_conversation(self.id, token, npc)


@pytest.fixture
def desk(tmp_path, llm):
    return Desk(make_service(tmp_path, llm))


# --- o caminho feliz ---------------------------------------------------------------------


def test_a_player_talks_and_the_whole_group_reads_it(desk, script):
    bia = desk.player("Bia")
    result = desk.talk(bia)
    assert (result.topic_id, result.reply) == ("oficio", "Forjo, moça. Foices e ferraduras.")
    assert [e.kind for e in result.events] == ["talk"]
    assert "Forjo, moça." in result.text
    [line] = desk.conversation(desk.host).exchanges
    assert (line.character_name, line.said, line.reply) == (
        "Bia",
        "Fale do seu ofício",
        "Forjo, moça. Foices e ferraduras.",
    )
    assert desk.conversation(bia) == desk.conversation(desk.host)
    assert len(script.calls(PICK_MARK)) == len(script.calls(REPLY_MARK)) == 1


def test_no_topic_is_a_free_chat(desk, script):
    script.pick = '{"topic": null}'
    bia = desk.player("Bia")
    result = desk.talk(bia, "Bom dia, Bram.")
    assert result.topic_id == ""
    [line] = desk.conversation(bia).exchanges
    assert (line.topic_id, line.said) == ("", "Bom dia, Bram.")


def test_the_talk_does_not_spend_the_action_nor_hold_the_turn(desk):
    bia = desk.player("Bia")
    desk.talk(bia)
    desk.talk(bia)  # de graça: pode de novo
    desk.cmd(bia, "testar persuadir normal")  # e a ação principal continua livre


def test_the_prompts_carry_no_secret_and_no_closed_topic(desk, script):
    bia = desk.player("Bia")
    desk.talk(bia)
    sent = "\n".join(m["content"] for r in script.requests for m in r["messages"])
    assert "chave-secreta" not in sent
    assert "caminho secreto" not in sent  # o fato do Bram ainda não foi revelado
    assert "Ele subiu a montanha" not in sent  # o texto de outro tópico nunca vai ao modelo


# --- recusas antes de chamar o LLM -------------------------------------------------------


def test_without_an_llm_the_talk_is_409(tmp_path):
    desk = Desk(make_service(tmp_path))
    bia = desk.player("Bia")
    failure = desk.refused(bia)
    assert (failure.status, failure.code) == (409, "llm_disabled")


def test_an_npc_out_of_sight_or_unknown_is_refused_the_same_way(desk, script):
    bia = desk.player("Bia")
    messages = set()
    for npc in ("sacerdote", "fantasma"):
        failure = desk.refused(bia, npc=npc)
        assert (failure.status, failure.code) == (422, "command_refused")
        messages.add(failure.message.replace(npc, "x"))
    assert len(messages) == 1
    assert script.requests == []


def test_an_npc_that_only_has_written_lines_is_refused(tmp_path, llm, script):
    def edit(data):
        next(n for n in data["npcs"] if n["id"] == "ferreiro")["talk"]["mode"] = "lines"

    desk = Desk(make_service(tmp_path, llm, edit))
    bia = desk.player("Bia")
    failure = desk.refused(bia)
    assert (failure.status, failure.code) == (422, "command_refused")
    assert script.requests == []


def test_a_stale_revision_a_missing_character_and_the_phase_are_refused(desk, script):
    bia = desk.player("Bia")
    stale = desk.refused(bia, revision=0)
    assert (stale.status, stale.code) == (409, "stale_revision")
    joined = desk.service.join_table(desk.id, JoinRequest(invite_code="convite", name="Caio"))
    nobody = desk.refused(joined.token)
    assert (nobody.status, nobody.code) == (403, "no_character")
    desk.service.set_phase(
        desk.id, desk.host, LifecycleRequest(action="pause", revision=desk.revision(desk.host))
    )
    paused = desk.refused(bia)
    assert (paused.status, paused.code) == (409, "paused")
    assert script.requests == []


def test_a_player_cannot_talk_as_someone_else(desk):
    bia = desk.player("Bia")
    desk.player("Caio")
    failure = desk.refused(bia, who="caio")
    assert (failure.status, failure.code) == (403, "forbidden")


def test_the_host_names_who_talks_when_there_are_several(desk):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    desk.cmd(desk.host, 'entrar caio "Caio"')
    failure = desk.refused(desk.host)
    assert (failure.status, failure.code) == (422, "actor_required")
    assert desk.talk(desk.host, who="caio").topic_id == "oficio"


# --- falhas do LLM e o estado de então ---------------------------------------------------


def test_a_failing_llm_is_502_and_changes_nothing(desk, script):
    bia = desk.player("Bia")
    script.status = 500
    before = desk.revision(bia)
    failure = desk.refused(bia)
    assert (failure.status, failure.code) == (502, "llm_unavailable")
    assert desk.revision(bia) == before


def test_an_event_during_the_call_does_not_lose_the_conversation(desk, script):
    bia = desk.player("Bia")
    desk.player("Caio")
    # um evento alheio entra enquanto o NPC "pensa": a revisão de então já não é a do pedido
    script.before_reply = lambda: desk.cmd(desk.host, "ferir caio 1")
    result = desk.talk(bia)
    assert result.topic_id == "oficio"
    assert len(desk.conversation(bia).exchanges) == 1


def test_a_talk_the_motor_no_longer_accepts_is_refused_at_the_end(desk, script):
    bia = desk.player("Bia")
    # o grupo sai da vila enquanto o NPC "pensa": o Bram já não está aqui
    script.before_reply = lambda: desk.cmd(desk.host, "bia: ir floresta")
    failure = desk.refused(bia)
    assert (failure.status, failure.code) == (409, "talk_stale")


# --- o custo do tópico -------------------------------------------------------------------


def test_a_costly_topic_spends_the_action_of_the_turn(tmp_path, llm):
    def edit(data):
        topics = next(n for n in data["npcs"] if n["id"] == "ferreiro")["talk"]["topics"]
        next(t for t in topics if t["id"] == "oficio")["costs_action"] = True

    desk = Desk(make_service(tmp_path, llm, edit))
    bia = desk.player("Bia")
    desk.player("Caio")
    assert not desk.talk(bia).turn_ended  # o Caio ainda não agiu
    failure = desk.refused(bia)
    assert (failure.status, failure.code) == (409, "already_acted")
