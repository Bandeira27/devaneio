"""Texto livre pela mesa: o LLM do anfitrião propõe, a política do jogador e o motor decidem."""

import json
import threading
import urllib.error
import urllib.request
from dataclasses import replace
from itertools import count

import pytest

from conftest import CAMPAIGN_PATH, make_storage, open_for_play, table_text
from devaneio.engine import GameStatus
from devaneio.llm import LlmConfig
from devaneio.server import ApiFailure, Catalog, TableService
from devaneio.server.http import make_server
from devaneio.server.models import (
    CommandRequest,
    CreateTableRequest,
    JoinRequest,
    LifecycleRequest,
    SayRequest,
)
from devaneio.server.presentation import MAX_NARRATIONS, MAX_TALK
from fakes import FakeLlmServer, sse

TOKENS = count(1)
PROPOSER_MARK = "APENAS com um objeto JSON"


def proposal(*actions, say=""):
    return json.dumps({"actions": list(actions), "say": say})


CHECK = {"kind": "check", "skill": "lutar", "difficulty": "normal"}
REST = {"kind": "rest"}
HIDDEN_ATTACK = {"kind": "attack", "weapon": "punhos", "target": "sacerdote"}


class Script:
    """O que o servidor de LLM falso responde: propostas em fila e a narração."""

    def __init__(self):
        self.proposals = []
        self.narration = "O vento muda de direção."
        self.narration_status = 200
        self.proposer_status = 200
        self.before_reply = None  # chamado no meio da chamada ao LLM (fora do lock da mesa)
        self.before_narration = None  # o mesmo, na chamada da narração
        self.requests = []

    def respond(self, body):
        self.requests.append(body)
        system = body["messages"][0]["content"]
        if PROPOSER_MARK in system:
            if self.before_reply:
                self.before_reply()
            if self.proposer_status != 200:
                return self.proposer_status, "falhou"
            reply = self.proposals.pop(0) if self.proposals else proposal()
            return 200, reply
        if self.before_narration:
            self.before_narration()
        return self.narration_status, self.narration

    def proposer_calls(self):
        return [r for r in self.requests if PROPOSER_MARK in r["messages"][0]["content"]]


@pytest.fixture
def script():
    return Script()


@pytest.fixture
def llm(script):
    with FakeLlmServer(script.respond) as server:
        yield server


@pytest.fixture
def service(tmp_path, llm):
    config = LlmConfig(base_url=llm.base_url, model="m-teste", api_key="chave-secreta")
    return TableService(
        Catalog(CAMPAIGN_PATH.parent),
        make_storage(tmp_path / "mesas", max_tables=10),
        llm=config,
        say_cooldown=0,  # o intervalo tem testes próprios, com relógio falso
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

    def say(self, token, text, *, revision=None):
        if revision is None:
            revision = self.revision(token)
        return self.service.say(self.id, token, SayRequest(text=text, revision=revision))

    def refused(self, token, text, *, revision=None):
        with pytest.raises(ApiFailure) as info:
            self.say(token, text, revision=revision)
        return info.value

    def raw(self):
        return table_text(self.service, self.id)

    def events(self, token, since=0):
        return self.service.get_events(self.id, token, since).events

    def view(self, token, since=0, since_talk=0, wait=0):
        return self.service.get_events(self.id, token, since, wait=wait, since_talk=since_talk)


@pytest.fixture
def desk(service):
    return Desk(service)


# --- fase da mesa -------------------------------------------------------------------


def test_the_phase_gates_the_free_text_without_calling_the_llm(desk, script):
    bia = desk.player("Bia")
    desk.cmd(desk.host, 'entrar ana "Ana"')

    def set_phase(phase):
        # a fase pela API de verdade: o anfitrião muda, os jogadores sentem
        action = {"paused": "pause", "ended": "end"}[phase]
        revision = desk.revision(desk.host)
        desk.service.set_phase(
            desk.id, desk.host, LifecycleRequest(action=action, revision=revision)
        )

    # em andamento já foi aberto por `open_for_play`: o fluxo normal da fase "running" é o dos outros testes
    assert desk.service.storage.exists(desk.id)
    set_phase("paused")
    error = desk.refused(bia, "olho em volta")
    assert (error.status, error.code) == (409, "paused")
    assert script.proposer_calls() == []  # recusado antes de gastar o LLM
    set_phase("ended")
    error = desk.refused(desk.host, "olho em volta")
    assert (error.status, error.code) == (409, "ended")
    assert script.proposer_calls() == []


# --- o caminho feliz ----------------------------------------------------------------


def test_the_llm_proposes_and_the_engine_applies(desk, script):
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK, say="Você respira fundo."))
    before = desk.revision(bia)
    result = desk.say(bia, "tento enfrentar o medo")
    assert result.say == "Você respira fundo."
    assert result.commands == ["testar lutar normal"]
    assert result.events[0].kind == "check"
    assert "Bia" in result.events[0].text
    # Mais o resumo do diretor, que fica só com o anfitrião.
    assert result.revision == before + len(result.events) + 1
    assert result.turn_ended is True  # Bia é a única com personagem: a ação dela fecha o turno
    assert desk.service.get_table(desk.id, bia).acted == {"bia": 0}  # registrada no turno 0


def test_the_whole_proposal_spends_one_main_action(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK, CHECK, CHECK))
    result = desk.say(bia, "tento três vezes")
    assert result.commands == ["testar lutar normal"] * 3
    assert desk.service.get_table(desk.id, bia).acted == {"bia": 0}
    error = desk.refused(bia, "e mais uma")
    assert (error.status, error.code) == (409, "already_acted")


def test_the_turn_closes_when_the_say_was_the_last_action(desk, script):
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK))
    result = desk.say(bia, "tento")
    assert result.turn_ended is True
    assert [e.kind for e in result.events][-2:] == ["check", "turn_end"]  # sem o resumo do diretor


def test_a_proposal_without_actions_changes_nothing(desk, script):
    bia = desk.player("Bia")
    script.proposals.append(proposal(say="Bram acena com a cabeça."))
    before = desk.raw()
    result = desk.say(bia, "cumprimento o ferreiro")
    assert result.say == "Bram acena com a cabeça."
    assert result.events == []
    assert result.commands == []
    assert desk.raw() == before  # nada gravado, ação principal intacta
    assert desk.service.get_table(desk.id, bia).acted == {}
    assert len(script.requests) == 1  # e sem narração para o que não aconteceu


def test_the_llm_cannot_aim_a_check_at_an_npc_the_player_does_not_see(desk, script):
    bia = desk.player("Bia")
    aimed = {**CHECK, "skill": "persuadir", "target": "sacerdote"}
    script.proposals += [proposal(aimed), proposal(aimed)]
    before = desk.raw()
    error = desk.refused(bia, "tento convencer o sacerdote")
    assert "alvo 'sacerdote' não está na partida" in error.message
    assert desk.raw() == before


def test_a_check_aimed_at_someone_in_sight_keeps_the_target(desk, script):
    bia = desk.player("Bia")
    script.proposals.append(
        proposal(
            {"kind": "check", "skill": "persuadir", "difficulty": "normal", "target": "ferreiro"}
        )
    )
    result = desk.say(bia, "tento convencer o ferreiro")
    assert result.commands == ["testar persuadir normal ferreiro"]


def test_an_absent_target_gets_an_empty_proposal_that_spends_nothing(desk, script):
    bia = desk.player("Bia")
    script.proposals.append(proposal(say="O sacerdote não está à vista."))
    before = desk.raw()
    result = desk.say(bia, "ataco o sacerdote")
    assert result.say == "O sacerdote não está à vista."
    assert result.events == []
    assert result.commands == []
    assert desk.raw() == before
    assert desk.service.get_table(desk.id, bia).acted == {}  # a ação do personagem não foi gasta
    assert len(script.requests) == 1


# --- a política vale para a proposta ------------------------------------------------


def test_the_llm_cannot_rest_for_a_player(desk, script):
    """`rest` encerra o turno de todos: é do anfitrião, e a proposta segue o papel de quem falou."""
    bia = desk.player("Bia")
    script.proposals += [proposal(REST), proposal(REST)]
    before = desk.raw()
    error = desk.refused(bia, "a gente descansa aqui")
    assert (error.status, error.code) == (422, "command_refused")
    assert "comando do anfitrião" in error.message
    assert desk.raw() == before
    second_attempt = script.proposer_calls()[1]["messages"][-1]["content"]
    assert "comando do anfitrião" in second_attempt  # a recusa voltou ao modelo como feedback


def test_the_llm_may_rest_for_the_host(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    desk.cmd(desk.host, "ferir ana 3")  # o motor só deixa descansar com alguém ferido
    script.proposals.append(proposal(REST))
    result = desk.say(desk.host, "acampamos")
    assert result.commands == ["descansar"]
    assert any(e.kind == "turn_end" for e in result.events)


def test_the_llm_cannot_attack_an_npc_the_player_does_not_see(desk, script):
    bia = desk.player("Bia")
    script.proposals += [proposal(HIDDEN_ATTACK), proposal(HIDDEN_ATTACK)]
    before = desk.raw()
    error = desk.refused(bia, "ataco o sacerdote")
    assert "alvo 'sacerdote' não está na partida" in error.message
    assert desk.raw() == before


def test_the_proposal_sees_the_session_advanced_by_its_own_moves(desk, script):
    """O sacerdote só aparece depois que o grupo chega às ruínas: a política julga cada ação
    sobre a sessão já avançada pelas anteriores."""
    bia = desk.player("Bia")
    walk = [{"kind": "move", "to": "floresta"}, {"kind": "move", "to": "ruinas"}]
    script.proposals.append(proposal(*walk, HIDDEN_ATTACK))
    result = desk.say(bia, "sigo até as ruínas e ataco o sacerdote")
    assert result.commands == ["ir floresta", "ir ruinas", "atacar punhos sacerdote"]
    texts = [e.text for e in result.events if e.kind == "move"]
    assert texts[-1] == "O grupo vai de Floresta Cinzenta para Ruínas do Templo."
    assert any(e.kind == "check" and e.text.startswith("Bia testa Lutar") for e in result.events)
    assert any(
        e.kind == "damage" and "Irmão Vael" in e.text for e in result.events
    )  # o contra-ataque


def test_a_player_may_attack_a_character_of_another_player(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    script.proposals.append(proposal({"kind": "attack", "weapon": "punhos", "target": "ana"}))
    result = desk.say(bia, "empurro a Ana")
    assert result.commands == ["atacar punhos ana"]
    assert result.events[0].kind == "check"
    assert result.events[0].text.startswith("Bia testa Lutar")


def test_a_proposal_that_is_not_json_twice_is_refused_and_changes_nothing(desk, script):
    bia = desk.player("Bia")
    script.proposals += ["isto não é json", "nem isto"]
    before = desk.raw()
    error = desk.refused(bia, "tento")
    assert (error.status, error.code) == (422, "command_refused")
    assert "o mestre (LLM) não propôs uma ação válida" in error.message
    assert len(script.proposer_calls()) == 2
    assert desk.raw() == before


def test_a_refusal_then_a_valid_second_try_is_applied(desk, script):
    bia = desk.player("Bia")
    script.proposals += [proposal(REST), proposal(CHECK)]
    result = desk.say(bia, "descanso e depois tento")
    assert result.commands == ["testar lutar normal"]


def test_the_speaker_is_the_players_own_character(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK))
    desk.say(bia, "tento")
    prompt = script.proposer_calls()[0]["messages"][1]["content"]
    assert "JOGADOR (Bia): tento" in prompt
    error = desk.refused(desk.player("Caio"), "ana: tento")
    assert (error.status, error.code) == (403, "forbidden")


def test_a_player_without_a_character_cannot_speak(desk):
    caio = desk.service.join_table(desk.id, JoinRequest(invite_code="convite", name="Caio")).token
    error = desk.refused(caio, "olá")
    assert (error.status, error.code) == (403, "no_character")


def test_the_host_names_the_speaker_when_they_own_none(desk):
    desk.player("Bia")
    error = desk.refused(desk.host, "olá")
    assert (error.status, error.code) == (422, "actor_required")


def test_a_host_with_two_characters_must_name_who_acts(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    desk.cmd(desk.host, 'entrar ze "Zé"')
    error = desk.refused(desk.host, "tento")
    assert (error.status, error.code) == (422, "actor_required")
    assert script.requests == []
    script.proposals.append(proposal(CHECK))
    result = desk.say(desk.host, "ze: tento")
    assert result.commands == ["testar lutar normal"]
    assert "Zé" in result.events[0].text
    assert desk.service.get_table(desk.id, desk.host).acted == {"ze": 0}
    assert "JOGADOR (Zé): tento" in script.proposer_calls()[0]["messages"][1]["content"]


# --- recusas antes de chamar o LLM --------------------------------------------------


def test_nothing_reaches_the_llm_when_the_table_refuses_first(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')  # com dois personagens, o turno não fecha sozinho
    bia = desk.player("Bia")
    seen = desk.revision(bia)
    desk.cmd(bia, "testar lutar normal")
    for revision, code in ((seen, "stale_revision"), (desk.revision(bia), "already_acted")):
        error = desk.refused(bia, "tento", revision=revision)
        assert (error.status, error.code) == (409, code)
    assert script.requests == []


def test_a_finished_game_refuses_before_the_llm(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    desk.cmd(desk.host, "ferir ana 99")
    desk.cmd(desk.host, "ferir bia 99")
    error = desk.refused(bia, "tento")
    assert (error.status, error.code) == (409, "ended")
    assert script.requests == []


def test_without_llm_the_table_says_so(tmp_path):
    service = TableService(
        Catalog(CAMPAIGN_PATH.parent), make_storage(tmp_path / "m", max_tables=2)
    )
    desk = Desk(service)
    error = desk.refused(desk.host, "olá")
    assert (error.status, error.code) == (409, "llm_disabled")


@pytest.mark.parametrize("token", [None, "token-errado"])
def test_say_needs_a_valid_token(desk, script, token):
    with pytest.raises(ApiFailure) as info:
        desk.service.say(desk.id, token, SayRequest(text="oi", revision=0))
    assert info.value.status == 401
    assert script.requests == []


def test_say_on_an_unknown_table_is_404(desk):
    with pytest.raises(ApiFailure) as info:
        desk.service.say("0123456789abcdef", desk.host, SayRequest(text="oi", revision=0))
    assert info.value.status == 404


# --- o LLM falha, ou a mesa muda enquanto ele pensa ---------------------------------


def test_an_llm_outage_is_a_502_without_provider_details(desk, script, capsys):
    bia = desk.player("Bia")
    script.proposer_status = 500
    before = desk.raw()
    error = desk.refused(bia, "tento")
    assert (error.status, error.code) == (502, "llm_unavailable")
    assert "falhou" not in error.message
    assert "m-teste" not in error.message
    assert "o LLM falhou" in capsys.readouterr().err  # o detalhe vai ao operador
    assert desk.raw() == before


def test_a_command_during_the_llm_call_does_not_lose_the_say(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK))

    def host_acts_meanwhile():  # o lock da mesa está livre durante a chamada ao LLM
        desk.cmd(desk.host, "ferir bia 1")

    script.before_reply = host_acts_meanwhile
    result = desk.say(bia, "tento")
    kinds = [e.kind for e in desk.events(bia)]
    assert kinds[-2:] == ["damage", "check"]  # o comando do anfitrião ficou, e a ação veio depois
    assert [e.kind for e in result.events] == ["check"]  # a resposta traz só o que a ação produziu
    assert result.revision == desk.revision(bia)
    assert result.commands == ["testar lutar normal"]


def test_a_join_during_the_llm_call_does_not_lose_the_say(desk, script):
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK))
    joined = {}

    def caio_joins_meanwhile():  # muda a mesa (jogadores), não a revisão dos eventos
        script.before_reply = None
        joined["caio"] = desk.service.join_table(
            desk.id, JoinRequest(invite_code="convite", name="Caio")
        )

    script.before_reply = caio_joins_meanwhile
    desk.say(bia, "tento")
    assert "check" in [e.kind for e in desk.events(bia)]
    assert desk.service.get_table(desk.id, joined["caio"].token).revision >= 0  # a entrada ficou


def test_the_speech_of_a_replayed_say_still_reaches_everyone(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK, say="O vento sopra."))
    script.before_reply = lambda: desk.cmd(desk.host, "ferir bia 1")
    desk.say(bia, "tento")
    talk, _ = desk.service.get_events(desk.id, desk.host, 0).talk, None
    assert [t.text for t in talk][-1] == "O vento sopra."


def test_the_replay_refuses_with_the_reason_when_the_action_no_longer_holds(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK))
    script.before_reply = lambda: desk.cmd(
        desk.host, "ferir bia 99"
    )  # Bia cai enquanto o mestre pensa
    before = [e.kind for e in desk.events(bia)]
    error = desk.refused(bia, "tento")
    assert (error.status, error.code) == (409, "say_stale")
    assert "a ação não vale mais" in error.message
    assert [e.kind for e in desk.events(bia)] == [*before, "damage"]  # nada da proposta ficou


def test_the_replay_refuses_if_the_same_character_acted_meanwhile(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK))
    script.before_reply = lambda: desk.cmd(bia, "testar lutar normal")
    error = desk.refused(bia, "tento")
    assert (error.status, error.code) == (409, "already_acted")


def test_the_replay_refuses_if_the_table_was_paused_meanwhile(desk, script):
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK))
    script.before_reply = lambda: desk.service.set_phase(
        desk.id, desk.host, LifecycleRequest(action="pause", revision=desk.revision(desk.host))
    )
    error = desk.refused(bia, "tento")
    assert (error.status, error.code) == (409, "paused")
    assert "check" not in [e.kind for e in desk.events(bia)]


def test_a_replayed_say_that_is_the_last_action_closes_the_turn(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK))
    script.before_reply = lambda: desk.cmd(
        desk.host, "testar lutar normal"
    )  # o último a agir é a Bia
    result = desk.say(bia, "tento")
    assert result.turn_ended is True
    assert desk.events(bia)[-1].kind == "turn_end"


def narrator_prompt(script):
    narrations = [r for r in script.requests if PROPOSER_MARK not in r["messages"][0]["content"]]
    return narrations[-1]["messages"][1]["content"]


def test_the_narrator_gets_the_memory_but_not_the_events_it_is_narrating(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    script.proposals.append(proposal({"kind": "move", "to": "floresta"}))
    desk.say(bia, "sigo para a floresta")
    script.proposals.append(proposal(CHECK))
    result = desk.say(desk.host, "tento lutar")
    prompt = narrator_prompt(script)
    memory, batch = prompt.split("Eventos:")
    assert "Grupo agora:\n- Local: Floresta Cinzenta" in memory
    assert "O grupo vai de Vila de Pedra Alta para Floresta Cinzenta." in memory
    assert result.events[0].text in batch
    assert result.events[0].text not in memory


def test_a_refused_replay_keeps_no_narration(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK))
    script.before_reply = lambda: desk.cmd(desk.host, "ferir bia 99")
    desk.refused(bia, "tento")
    assert desk.service.storage.presentation(desk.id).narrations() == {}
    assert all(e.narration is None for e in desk.events(bia))


def test_a_replayed_say_gets_the_grammar_prose_not_a_narration_of_old_events(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK))
    script.before_reply = lambda: desk.cmd(desk.host, "ferir bia 1")
    desk.say(bia, "tento")
    assert all(e.narration is None for e in desk.events(bia))


def test_a_second_say_while_one_is_running_is_refused(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    caio = desk.player("Caio")
    script.proposals.append(proposal(CHECK))
    inner = {}

    def caio_speaks_meanwhile():
        script.before_reply = None
        try:
            desk.say(caio, "eu também")
        except ApiFailure as exc:
            inner["error"] = exc

    script.before_reply = caio_speaks_meanwhile
    desk.say(bia, "tento")
    assert (inner["error"].status, inner["error"].code) == (409, "say_busy")


def test_the_slot_is_free_again_after_a_failure(desk, script):
    bia = desk.player("Bia")
    script.proposer_status = 500
    desk.refused(bia, "tento")
    script.proposer_status = 200
    script.proposals.append(proposal(CHECK))
    assert desk.say(bia, "tento de novo").commands == ["testar lutar normal"]


def test_two_simultaneous_says_apply_at_most_one(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    caio = desk.player("Caio")
    revisions = {t: desk.revision(t) for t in (bia, caio)}
    script.proposals += [proposal(CHECK), proposal(CHECK)]
    outcomes = []

    def speak(token):
        try:
            desk.say(token, "tento", revision=revisions[token])
            outcomes.append("ok")
        except ApiFailure as exc:
            outcomes.append(exc.code)

    threads = [threading.Thread(target=speak, args=(t,)) for t in (bia, caio)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert outcomes.count("ok") <= 1
    assert set(outcomes) <= {"ok", "say_busy", "stale_revision", "say_stale", "already_acted"}


# --- narração do LLM ---------------------------------------------------------------


def test_the_llm_paragraph_is_the_same_for_every_reader_and_only_in_memory(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK))
    result = desk.say(bia, "tento")
    assert result.events[0].narration == "O vento muda de direção."
    assert all(e.narration is None for e in result.events[1:])  # só o primeiro do lote
    assert all(e.prose and e.prose != "O vento muda de direção." for e in result.events)
    for token in (bia, desk.host):
        events = desk.events(token, result.events[0].index)
        assert events == result.events
    assert "O vento muda" not in desk.raw()  # a narração nunca vai ao arquivo


def test_if_the_narration_fails_the_grammar_is_used(desk, script, capsys):
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK))
    script.narration_status = 500
    result = desk.say(bia, "tento")
    assert result.events[0].prose  # a da gramática continua lá
    assert result.events[0].narration is None
    assert "narração por LLM indisponível" in capsys.readouterr().err


def test_a_narration_in_data_format_is_dropped_and_the_grammar_is_used(desk, script):
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK))
    script.narration = '{"x": 1}'
    result = desk.say(bia, "tento")
    assert result.events[0].narration is None
    assert result.events[0].prose
    assert desk.service.storage.presentation(desk.id).narrations() == {}


def test_old_events_keep_the_grammar(desk, script):
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK))
    desk.say(bia, "tento")
    first = desk.events(bia)[0]
    assert first.prose
    assert first.narration is None


def test_the_prose_paragraph_wakes_long_pollers_with_the_llm_text(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    seen = desk.revision(bia)
    script.proposals.append(proposal(CHECK))
    box = {}

    def poll():
        box["view"] = desk.service.get_events(desk.id, desk.host, seen, wait=10)

    thread = threading.Thread(target=poll)
    thread.start()
    desk.say(bia, "tento")
    thread.join(timeout=10)
    assert box["view"].events[0].narration == "O vento muda de direção."


def test_the_api_key_never_appears_in_a_say_result(desk, script):
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK, say="ok"))
    result = desk.say(bia, "tento")
    assert "chave-secreta" not in result.model_dump_json()
    assert result.status is GameStatus.ACTIVE


# --- pela rota HTTP -----------------------------------------------------------------


def post(base, path, body, token):
    request = urllib.request.Request(  # noqa: S310 — servidor local do teste
        base + path,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=10) as response:  # noqa: S310 — idem
            return response.status, json.loads(response.read())
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read())


def test_say_over_http(desk, script):
    bia = desk.player("Bia")
    server = make_server("127.0.0.1", 0, desk.service)
    thread = threading.Thread(target=lambda: server.serve_forever(poll_interval=0.02), daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{server.server_address[1]}"
        path = f"/tables/{desk.id}/say"
        revision = desk.revision(bia)
        script.proposals.append(proposal(CHECK, say="Boa sorte."))
        status, result = post(base, path, {"text": "tento", "revision": revision}, bia)
        assert status == 200
        assert result["say"] == "Boa sorte."
        assert result["commands"] == ["testar lutar normal"]
        assert result["events"][0]["narration"] == "O vento muda de direção."
        cases = [
            ({"text": "tento", "revision": revision}, bia, 409, "stale_revision"),
            ({"text": "tento"}, bia, 400, "bad_request"),
            ({"text": "", "revision": 0}, bia, 400, "bad_request"),
            ({"text": "a" + chr(0x202E) + "b", "revision": 0}, bia, 400, "bad_request"),
            ({"text": "x" * 501, "revision": 0}, bia, 400, "bad_request"),
            ({"text": "oi", "revision": 0}, "token-errado", 401, "unauthorized"),
        ]
        for body, token, expected_status, code in cases:
            got_status, got = post(base, path, body, token)
            assert (got_status, got["error"]["code"]) == (expected_status, code), body
    finally:
        server.shutdown()
        server.server_close()


# --- o que o LLM devolve chega limpo à tela dos outros -----------------------------


def test_control_and_invisible_characters_from_the_llm_never_reach_the_players(desk, script):
    bia = desk.player("Bia")
    dirty = "Bram diz:" + chr(0x1B) + "[2J ANA" + chr(0x202E) + " saiu" + chr(0x200B) + "."
    script.narration = dirty
    script.proposals.append(proposal(CHECK, say="Oi" + chr(0x1B) + "[31m" + chr(0x202E) + "!"))
    result = desk.say(bia, "tento")
    assert result.say == "Oi[31m!"
    assert result.events[0].narration == "Bram diz:[2J ANA saiu."


def test_only_the_latest_narrations_are_kept(desk):
    desk.service.storage.presentation(desk.id).store_narrations(
        {i: f"p{i}" for i in range(MAX_NARRATIONS + 5)}
    )
    kept = desk.service.storage.presentation(desk.id).narrations()
    assert len(kept) == MAX_NARRATIONS
    assert min(kept) == 5
    assert kept[MAX_NARRATIONS + 4] == f"p{MAX_NARRATIONS + 4}"


def test_the_llm_cannot_make_a_fallen_character_act(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    desk.cmd(desk.host, "ferir bia 99")
    script.proposals += [proposal(CHECK), proposal(CHECK)]
    before = desk.raw()
    error = desk.refused(bia, "tento")
    assert (error.status, error.code) == (422, "command_refused")
    assert "fora de combate" in error.message
    assert desk.raw() == before


def test_the_shared_narration_never_sees_what_only_the_host_sees(desk, script):
    """O anfitrião ataca, por texto livre, um NPC que os jogadores não veem: o parágrafo do LLM
    vai a todos, então o narrador só recebe os eventos que os jogadores veem. O teste do ataque guarda
    o alvo escondido e some da vista deles junto com o dano: não sobra evento para narrar."""
    desk.cmd(desk.host, 'entrar ana "Ana" FOR=5 AGI=1 MEN=1 PRE=1')
    bia = desk.player("Bia")
    script.proposals.append(proposal(HIDDEN_ATTACK))
    result = desk.say(desk.host, "ataco o sacerdote à distância")
    assert any(e.kind == "damage" for e in result.events)  # o anfitrião vê o dano
    assert "Irmão Vael" in result.text
    narrator_calls = [
        r for r in script.requests if PROPOSER_MARK not in r["messages"][0]["content"]
    ]
    assert narrator_calls == []
    for_bia = desk.events(bia, since=result.events[0].index)
    assert "Irmão Vael" not in " ".join(e.text for e in for_bia)
    assert "Irmão Vael" not in " ".join(e.narration or "" for e in for_bia)


# --- intervalo entre textos livres do mesmo jogador --------------------------------


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def slow(tmp_path, llm, clock):
    """Uma mesa com intervalo de 30 s entre textos livres do mesmo jogador, no relógio falso."""
    config = LlmConfig(base_url=llm.base_url, model="m-teste")
    service = TableService(
        Catalog(CAMPAIGN_PATH.parent),
        make_storage(tmp_path / "mesas", max_tables=4, clock=clock),
        llm=config,
        say_cooldown=30,
        token_source=lambda: f"token-{next(TOKENS)}",
        invite_source=lambda: "convite",
    )
    return Desk(service)


def test_the_same_player_must_wait_between_free_texts(slow, script, clock):
    slow.cmd(slow.host, 'entrar ana "Ana"')  # dois personagens: o turno não fecha entre os say
    bia = slow.player("Bia")
    script.proposals += [proposal(say="Bram acena."), proposal(CHECK)]
    slow.say(bia, "cumprimento")
    error = slow.refused(bia, "e agora tento")
    assert (error.status, error.code) == (429, "say_rate_limited")
    assert "espere 30 s" in error.message
    assert len(script.proposer_calls()) == 1  # a segunda nem chegou ao LLM
    clock.now += 12
    assert "espere 18 s" in slow.refused(bia, "e agora tento").message
    clock.now += 18
    assert slow.say(bia, "e agora tento").commands == ["testar lutar normal"]


def test_the_interval_is_per_player(slow, script):
    slow.cmd(slow.host, 'entrar ana "Ana"')
    bia = slow.player("Bia")
    caio = slow.player("Caio")
    script.proposals += [proposal(CHECK), proposal(CHECK)]
    slow.say(bia, "tento")
    assert slow.say(caio, "eu também").commands == ["testar lutar normal"]


def test_an_empty_proposal_and_an_llm_failure_both_count(slow, script):
    bia = slow.player("Bia")
    script.proposals.append(proposal(say="Só conversa."))
    slow.say(bia, "oi")
    assert slow.refused(bia, "oi de novo").code == "say_rate_limited"
    caio = slow.player("Caio")
    script.proposer_status = 500
    assert slow.refused(caio, "tento").code == "llm_unavailable"
    assert slow.refused(caio, "tento de novo").code == "say_rate_limited"


def test_a_say_the_table_refuses_first_does_not_start_the_interval(slow, script):
    slow.cmd(slow.host, 'entrar ana "Ana"')
    bia = slow.player("Bia")
    stale = slow.revision(bia) - 1
    assert slow.refused(bia, "tento", revision=stale).code == "stale_revision"
    script.proposals.append(proposal(CHECK))
    assert slow.say(bia, "tento").commands == ["testar lutar normal"]


# --- a fala do mestre vai a todos ---------------------------------------------------


def test_the_speech_reaches_every_reader_in_the_talk_log(desk, script):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    caio = desk.player("Caio")
    script.proposals.append(proposal(CHECK, say="Bram diz: cuidado na trilha."))
    before = desk.revision(bia)
    result = desk.say(bia, "tento")
    assert result.say == "Bram diz: cuidado na trilha."
    for token in (bia, caio, desk.host):
        view = desk.view(token)
        [talk] = view.talk
        assert talk.text == "Bram diz: cuidado na trilha."
        assert talk.to == "bia"
        assert talk.after == before  # antes dos eventos da ação
        assert view.talk_seq == talk.seq
    assert "cuidado na trilha" not in desk.raw()  # só em memória


def test_a_conversation_without_events_reaches_everyone_too(desk, script):
    """A fala não depende de evento novo: nada é gravado e todos a leem no mural."""
    bia = desk.player("Bia")
    caio = desk.player("Caio")
    script.proposals.append(proposal(say="Bram sussurra um segredo."))
    before = desk.raw()
    result = desk.say(bia, "pergunto ao ferreiro")
    assert result.say == "Bram sussurra um segredo."
    assert result.events == []
    assert desk.raw() == before
    view = desk.view(caio)
    assert [(t.to, t.text) for t in view.talk] == [("bia", "Bram sussurra um segredo.")]
    assert desk.view(caio, since_talk=view.talk_seq).talk == []  # já visto: nada novo


def test_talk_entries_are_numbered_in_order_and_old_ones_leave(desk, script):
    bia = desk.player("Bia")
    script.proposals += [proposal(say="um"), proposal(say="dois")]
    desk.say(bia, "a")
    desk.say(bia, "b")
    first, second = desk.view(bia).talk
    assert (first.text, second.text) == ("um", "dois")
    assert second.seq == first.seq + 1
    for number in range(MAX_TALK + 5):
        desk.service.storage.presentation(desk.id).add_talk(after=0, to="bia", text=f"t{number}")
    kept = desk.view(bia).talk
    assert len(kept) == MAX_TALK
    assert kept[-1].text == f"t{MAX_TALK + 4}"


def test_a_talk_only_say_wakes_a_long_poller(desk, script):
    bia = desk.player("Bia")
    caio = desk.player("Caio")
    base = desk.view(caio)
    box = {}

    def poll():
        box["view"] = desk.view(caio, since=base.revision, since_talk=base.talk_seq, wait=10)

    thread = threading.Thread(target=poll)
    thread.start()
    script.proposals.append(proposal(say="Alguém chegou à vila."))
    desk.say(bia, "olho a estrada")
    thread.join(timeout=10)
    assert box["view"].events == []  # nenhum evento: só a fala acordou o poller
    assert [t.text for t in box["view"].talk] == ["Alguém chegou à vila."]


def test_the_speech_survives_a_failed_narration(desk, script):
    bia = desk.player("Bia")
    script.narration_status = 500
    script.proposals.append(proposal(CHECK, say="Boa sorte."))
    result = desk.say(bia, "tento")
    assert result.events[0].narration is None
    assert [t.text for t in desk.view(bia).talk] == ["Boa sorte."]


def test_the_prompt_never_carries_events_the_players_do_not_see(desk, script):
    """A fala do mestre vai a todos: o modelo não pode ter visto o que só o anfitrião vê."""
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    desk.cmd(desk.host, 'ferir sacerdote 2 "armadilha"')
    script.proposals.append(proposal(CHECK, say="Cuidado."))
    desk.say(bia, "tento")
    prompt = script.proposer_calls()[0]["messages"][1]["content"]
    assert "Irmão Vael" not in prompt


def test_an_attack_on_a_hidden_npc_gets_no_shared_narration(desk, script):
    """O ataque ao NPC escondido gera um teste e um dano, ambos escondidos dos jogadores (o teste
    guarda o alvo): a narração é a mesma para todos, então nenhum dos dois a recebe, nem para o
    anfitrião, e a fala do mestre continua chegando."""
    desk.cmd(desk.host, 'entrar ana "Ana" FOR=5 AGI=1 MEN=1 PRE=1')
    bia = desk.player("Bia")
    script.proposals.append(proposal(HIDDEN_ATTACK, say="Cuidado, Ana."))
    result = desk.say(desk.host, "ataco o sacerdote")
    assert [e.kind for e in result.events] == ["check", "damage"]
    check, damage = result.events
    assert check.narration is None
    assert damage.narration is None
    assert desk.events(bia, since=check.index) == []
    assert [t.text for t in desk.view(bia).talk] == ["Cuidado, Ana."]


def test_npc_secrets_stay_out_of_the_llm_prompt_by_default(desk, script):
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK))
    desk.say(bia, "pergunto ao ferreiro")
    prompt = script.proposer_calls()[0]["messages"][1]["content"]
    assert "Bram" in prompt
    assert "caminho secreto" not in prompt  # o segredo do ferreiro


def test_the_host_can_opt_in_to_sending_the_secrets(tmp_path, llm, script):
    config = LlmConfig(base_url=llm.base_url, model="m-teste")
    service = TableService(
        Catalog(CAMPAIGN_PATH.parent),
        make_storage(tmp_path / "mesas", max_tables=2),
        llm=config,
        say_cooldown=0,
        llm_secrets=True,
        token_source=lambda: f"token-{next(TOKENS)}",
        invite_source=lambda: "convite",
    )
    desk = Desk(service)
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK))
    desk.say(bia, "pergunto ao ferreiro")
    assert "caminho secreto" in script.proposer_calls()[0]["messages"][1]["content"]


# --- quem está falando com o mestre (#72) ---------------------------------------------


def test_everyone_sees_who_is_talking_while_the_llm_thinks(desk, script):
    bia = desk.player("Bia")
    bia_id = desk.service.get_table(desk.id, bia).you
    seen = {}
    script.before_reply = lambda: seen.update(
        host=desk.view(desk.host).speaking, bia=desk.view(bia).speaking
    )
    desk.say(bia, "tento enfrentar o medo")
    assert seen == {"host": bia_id, "bia": bia_id}


def test_nobody_is_talking_once_the_answer_is_applied(desk, script):
    bia = desk.player("Bia")
    script.proposals.append(proposal(CHECK))
    desk.say(bia, "tento enfrentar o medo")
    assert desk.view(desk.host).speaking is None


def test_nobody_is_talking_after_the_llm_fails(desk, script):
    bia = desk.player("Bia")
    script.proposer_status = 500
    assert desk.refused(bia, "tento enfrentar o medo").status == 502
    assert desk.view(desk.host).speaking is None


def test_a_refused_text_never_shows_a_speaker(desk, script):
    bia = desk.player("Bia")
    seen = []
    script.before_reply = lambda: seen.append(desk.view(desk.host).speaking)
    desk.refused(bia, "tento", revision=0)  # revisão velha: recusado antes de chamar o LLM
    assert seen == []
    assert desk.view(desk.host).speaking is None


def test_a_waiting_reader_wakes_when_someone_starts_and_stops_talking(desk, script):
    bia = desk.player("Bia")
    bia_id = desk.service.get_table(desk.id, bia).you
    since = desk.revision(desk.host)
    woke = {}

    def wait_for(name, known):
        result = {}

        def read():
            result["view"] = desk.service.get_events(
                desk.id, desk.host, since, wait=10, since_speaking=known
            )

        thread = threading.Thread(target=read)
        thread.start()
        woke[name] = (thread, result)

    def started():
        thread, result = woke["start"]
        thread.join(timeout=5)
        woke["seen_start"] = result.get("view")
        wait_for("stop", bia_id)

    wait_for("start", "")
    script.before_reply = started
    desk.say(bia, "tento enfrentar o medo")
    thread, result = woke["stop"]
    thread.join(timeout=5)
    assert woke["seen_start"].speaking == bia_id
    assert result["view"].speaking is None


def test_a_reader_that_does_not_report_the_speaker_is_not_woken_by_it(desk, script):
    bia = desk.player("Bia")
    since = desk.revision(desk.host)
    before = desk.service.storage.version(desk.id)
    script.before_reply = lambda: None
    desk.say(bia, "tento")
    # Sem `since_speaking` o leitor não conhece o estado: a mudança só chega na próxima leitura normal.
    view = desk.service.get_events(desk.id, desk.host, since, wait=1)
    assert view.speaking is None
    assert desk.service.storage.version(desk.id) > before


# --- narração em pedaços ------------------------------------------------------------


def published(desk, monkeypatch):
    """Cada rascunho que os clientes puderam ler, na ordem em que a mesa os anunciou."""
    storage = desk.service.storage
    drafts = []
    announce = storage.announce_change

    def spy(table_id):
        draft, _ = storage.presentation(table_id).draft()
        if draft is not None and (not drafts or drafts[-1] != draft):
            drafts.append(draft)
        announce(table_id)

    monkeypatch.setattr(storage, "announce_change", spy)
    return drafts


def campaign_without_dice_animation(desk, monkeypatch):
    say = desk.service._say
    load = say._load

    def quiet(table_id):
        session = load(table_id)
        campaign = session.campaign.model_copy(update={"dice_animation": False})
        return replace(session, campaign=campaign)

    monkeypatch.setattr(say, "_load", quiet)


def test_the_narration_reaches_the_table_sentence_by_sentence(desk, script, monkeypatch):
    bia = desk.player("Bia")
    campaign_without_dice_animation(desk, monkeypatch)
    drafts = published(desk, monkeypatch)
    script.proposals = [proposal(CHECK)]
    script.narration = sse("A névoa sobe. ", "O grupo ", "avança.")
    result = desk.say(bia, "vamos para a floresta")
    assert [list(d.pieces) for d in drafts] == [
        ["A névoa sobe."],
        ["A névoa sobe.", "O grupo avança."],
    ]
    assert result.events[0].narration == "A névoa sobe. O grupo avança."
    assert desk.view(bia).draft is None


def test_without_streaming_there_is_no_draft(desk, script, monkeypatch):
    bia = desk.player("Bia")
    campaign_without_dice_animation(desk, monkeypatch)
    drafts = published(desk, monkeypatch)
    script.proposals = [proposal(CHECK)]
    result = desk.say(bia, "vamos para a floresta")
    assert drafts == []
    assert result.events[0].narration == "O vento muda de direção."


def test_a_narration_cut_midway_leaves_an_interrupted_draft(desk, script, monkeypatch, capsys):
    bia = desk.player("Bia")
    campaign_without_dice_animation(desk, monkeypatch)
    script.proposals = [proposal(CHECK)]
    script.narration = sse("Metade. ", done=False)
    result = desk.say(bia, "vamos para a floresta")
    assert result.events[0].narration is None
    draft = desk.view(bia).draft
    assert draft.interrupted
    assert draft.pieces == []
    assert draft.after == result.revision


def test_the_next_say_clears_the_interrupted_draft(desk, script, monkeypatch, capsys):
    bia = desk.player("Bia")
    campaign_without_dice_animation(desk, monkeypatch)
    script.proposals = [proposal(CHECK), proposal()]
    script.narration = sse("Metade. ", done=False)
    desk.say(bia, "vamos para a floresta")
    desk.say(bia, "olho em volta")
    assert desk.view(bia).draft is None


def test_a_roll_the_table_animates_is_not_told_before_the_dice(desk, script, monkeypatch):
    bia = desk.player("Bia")
    drafts = published(desk, monkeypatch)
    script.proposals = [proposal(CHECK)]
    script.narration = sse("Bia consegue. ")
    desk.say(bia, "luto")
    assert drafts == []
    assert "stream" not in script.requests[-1]


def test_a_roll_is_streamed_when_the_campaign_shows_no_dice(desk, script, monkeypatch):
    bia = desk.player("Bia")
    campaign_without_dice_animation(desk, monkeypatch)
    drafts = published(desk, monkeypatch)
    script.proposals = [proposal(CHECK)]
    script.narration = sse("Bia consegue. ")
    desk.say(bia, "luto")
    assert [list(d.pieces) for d in drafts] == [["Bia consegue."]]


def would_wait(desk, token, monkeypatch, **known):
    """Se a leitura com espera fica esperando (sem relógio: a vaga de espera é negada e anotada)."""
    asked = []
    monkeypatch.setattr(desk.service.storage, "enter_wait", asked.append)
    desk.service.get_events(desk.id, token, 999, wait=10, **known)
    return bool(asked)


def test_a_new_piece_wakes_who_is_waiting_for_the_table(desk, monkeypatch):
    bia = desk.player("Bia")
    presentation = desk.service.storage.presentation(desk.id)
    seen = desk.view(bia).draft_seq
    assert would_wait(desk, bia, monkeypatch, since_draft=seen)
    presentation.add_piece("Uma frase.")
    assert not would_wait(desk, bia, monkeypatch, since_draft=seen)
    view = desk.view(bia)
    assert view.draft.pieces == ["Uma frase."]
    assert view.draft_seq > seen


def test_a_reader_that_does_not_report_the_draft_is_not_woken_by_it(desk, monkeypatch):
    bia = desk.player("Bia")
    desk.service.storage.presentation(desk.id).add_piece("Uma frase.")
    assert would_wait(desk, bia, monkeypatch)


def test_a_table_that_moves_while_the_narration_is_written_interrupts_the_draft(
    desk, script, monkeypatch
):
    desk.cmd(desk.host, 'entrar ana "Ana"')
    bia = desk.player("Bia")
    campaign_without_dice_animation(desk, monkeypatch)
    drafts = published(desk, monkeypatch)
    script.proposals = [proposal(CHECK)]
    script.narration = sse("Bia consegue. ")
    script.before_narration = lambda: desk.cmd(desk.host, "ir floresta")
    result = desk.say(bia, "luto")
    assert [list(d.pieces) for d in drafts if not d.interrupted] == [["Bia consegue."]]
    assert [e.narration for e in result.events] == [None] * len(result.events)
    draft = desk.view(bia).draft
    assert draft.interrupted
    assert draft.pieces == []
    assert draft.after == result.revision


def test_a_say_refused_after_the_writing_started_interrupts_the_draft(desk, script, monkeypatch):
    bia = desk.player("Bia")
    campaign_without_dice_animation(desk, monkeypatch)
    drafts = published(desk, monkeypatch)
    before = desk.revision(bia)
    script.proposals = [proposal(CHECK)]
    script.narration = sse("Bia consegue. ")

    def pause():
        request = LifecycleRequest(action="pause", revision=desk.revision(desk.host))
        desk.service.set_phase(desk.id, desk.host, request)

    script.before_narration = pause
    assert desk.refused(bia, "luto").code == "paused"
    assert [list(d.pieces) for d in drafts if not d.interrupted] == [["Bia consegue."]]
    view = desk.view(bia)
    assert view.draft.interrupted
    assert view.draft.pieces == []
    assert view.draft.after == before
    assert view.speaking is None


def test_an_unexpected_failure_after_the_writing_does_not_leave_the_draft_alive(
    desk, script, monkeypatch
):
    bia = desk.player("Bia")
    campaign_without_dice_animation(desk, monkeypatch)
    script.proposals = [proposal(CHECK)]
    script.narration = sse("Bia consegue. ")

    def broken_disk(table_id, session):
        raise OSError("disco cheio")

    monkeypatch.setattr(desk.service._say, "_save", broken_disk)
    with pytest.raises(OSError, match="disco cheio"):
        desk.say(bia, "luto")
    assert desk.view(bia).draft.interrupted
    assert desk.view(bia).speaking is None


def test_a_batch_only_the_host_sees_never_becomes_a_draft(desk, script, monkeypatch):
    desk.cmd(desk.host, 'entrar ana "Ana" FOR=5 AGI=1 MEN=1 PRE=1')
    bia = desk.player("Bia")
    campaign_without_dice_animation(desk, monkeypatch)
    drafts = published(desk, monkeypatch)
    script.proposals = [proposal(HIDDEN_ATTACK)]
    script.narration = sse("O sacerdote cambaleia. ")
    desk.say(desk.host, "ataco o sacerdote à distância")
    assert drafts == []
    assert desk.view(bia).draft is None
