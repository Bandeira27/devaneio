"""O comando ``falar``: o jogo compõe a conversa, e a mesa a confere pela política do jogador."""

import json
from dataclasses import replace

import pytest

from conftest import CAMPAIGN_PATH
from devaneio.game import COMMANDS, CommandError, Player, TableMeta, execute, new_game
from devaneio.game.commands.help import HELP
from devaneio.server import ApiFailure, policy
from devaneio.server.models import CommandRequest
from devaneio.server.turns import apply, authorize_proposal, check_turn, hidden_events, resolve

TOPICS = [
    {"id": "conversa", "label": "Conversa longa", "text": "Sente-se.", "costs_action": True},
    {"id": "oficio", "label": "O ofício", "text": "Forjo o que a vila precisa."},
    {
        "id": "desconto",
        "label": "Pedir desconto",
        "text": "Está bem, vá lá.",
        "text_fail": "Nem pensar.",
        "check": {"skill": "persuadir", "difficulty": "normal"},
    },
]


@pytest.fixture
def session(tmp_path):
    data = json.loads(CAMPAIGN_PATH.read_text(encoding="utf-8"))
    data["rules"] = []  # as regras de exemplo citam os tópicos do arquivo, não estes
    for npc in data["npcs"]:
        npc.pop("talk", None)
    next(n for n in data["npcs"] if n["id"] == "ferreiro")["talk"] = {"topics": TOPICS}
    path = tmp_path / "campanha.json"
    path.write_text(json.dumps(data), encoding="utf-8")
    base = new_game(path, tmp_path / "p.json", seed=7)
    base, _ = execute(base, 'entrar bia "Bia"')
    return base


def player(role="player", *characters):
    return Player.model_validate(
        {"name": "P", "role": role, "token_hash": "h", "character_ids": list(characters)}
    )


# --- o comando ---------------------------------------------------------------------------


def test_falar_is_a_game_command_with_help():
    assert "falar" in COMMANDS
    assert "falar <npc> [<tópico>]" in HELP


def test_without_a_topic_it_lists_what_the_npc_accepts_and_changes_nothing(session):
    same, text = execute(session, "falar ferreiro")
    assert same.state == session.state
    assert text == (
        "Bram aceita conversar sobre:\n  conversa: Conversa longa\n  oficio: O ofício"
        "\n  desconto: Pedir desconto"
    )


def test_a_topic_logs_the_talk_and_answers(session):
    after, text = execute(session, "falar ferreiro oficio")
    assert text.endswith("Bram diz: «Forjo o que a vila precisa.»")
    assert after.state.events[-1].kind == "talk"
    assert len(after.state.events) == len(session.state.events) + 1


def test_a_topic_with_a_check_shows_the_roll_before_the_answer(session):
    _, text = execute(session, "falar ferreiro desconto")
    first, second = text.split("\n", 1)
    assert "persuadir" in first.lower()
    assert "Bram" in second


def test_the_speaker_can_be_named_when_there_are_several(session):
    session, _ = execute(session, 'entrar ana "Ana"')
    with pytest.raises(CommandError, match=r"há vários personagens"):
        execute(session, "falar ferreiro oficio")
    after, _ = execute(session, "ana: falar ferreiro oficio")
    assert after.state.events[-1].data["actor_id"] == "ana"


@pytest.mark.parametrize(
    ("line", "message"),
    [
        ("falar", r"uso: falar <npc> \[<tópico>\]"),
        ("falar ferreiro oficio extra", r"uso: falar"),
        ("falar ferreiro nada", r"npc 'ferreiro' não conversa sobre 'nada'"),
        ("falar sacerdote oficio", r"npc 'sacerdote' não está aqui"),
    ],
)
def test_refusals_are_command_errors(session, line, message):
    with pytest.raises(CommandError, match=message):
        execute(session, line)


def test_the_listing_leaves_out_what_was_already_talked(session):
    after, _ = execute(session, "falar ferreiro oficio")
    _, text = execute(after, "falar ferreiro")
    assert text == (
        "Bram aceita conversar sobre:\n  conversa: Conversa longa\n  desconto: Pedir desconto"
    )


def test_an_npc_with_nothing_open_has_nothing_to_list(session):
    hostile = replace(session, state=_hostile(session.state))
    with pytest.raises(CommandError, match=r"Bram não tem o que conversar agora"):
        execute(hostile, "falar ferreiro")


def _hostile(state):
    npcs = {k: v.model_copy(update={"disposition": -9}) for k, v in state.npcs.items()}
    return state.model_copy(update={"npcs": npcs})


def test_a_fallen_character_cannot_talk(session):
    both, _ = execute(session, 'entrar ana "Ana"')
    hurt, _ = execute(both, "ferir bia 99")
    with pytest.raises(CommandError, match=r"fora de combate"):
        execute(hurt, "bia: falar ferreiro oficio")


def test_nobody_talks_after_the_game_is_over(session):
    over, _ = execute(session, "ferir bia 99")
    with pytest.raises(CommandError, match=r"derrota"):
        execute(over, "falar ferreiro oficio")


# --- a política da mesa ------------------------------------------------------------------


def test_falar_has_its_own_kind_in_the_policy():
    assert frozenset({"falar"}) == policy.TALK
    assert policy.classify("falar") == "talk"


def test_a_player_talks_as_their_own_character_and_it_costs_no_action(session):
    plan = resolve(player("player", "bia"), "falar ferreiro oficio", session.state)
    assert (plan.kind, plan.actor, plan.line) == ("talk", "bia", "bia: falar ferreiro oficio")
    table = TableMeta.model_validate({"invite_hash": "i", "acted": {"bia": session.state.turn}})
    check_turn(table, session.state, plan, len(session.state.events))  # já agiu, e ainda pode falar


def test_a_talk_needs_the_revision_the_player_saw(session):
    plan = resolve(player("player", "bia"), "falar ferreiro oficio", session.state)
    table = TableMeta.model_validate({"invite_hash": "i"})
    with pytest.raises(ApiFailure) as stale:
        check_turn(table, session.state, plan, len(session.state.events) - 1)
    assert stale.value.code == "stale_revision"


def test_a_player_cannot_talk_for_someone_else(session):
    with pytest.raises(ApiFailure) as owner:
        resolve(player("player", "bia"), "ana: falar ferreiro oficio", session.state)
    assert (owner.value.status, owner.value.code) == (403, "forbidden")


@pytest.mark.parametrize("npc", ["sacerdote", "fantasma", "bia"])
def test_a_player_gets_the_same_answer_for_an_npc_out_of_sight_or_that_does_not_exist(session, npc):
    with pytest.raises(ApiFailure) as refused:
        resolve(player("player", "bia"), f"falar {npc} oficio", session.state)
    assert (refused.value.status, refused.value.code) == (422, "command_refused")
    assert refused.value.message == f"npc '{npc}' não está aqui"


def test_the_host_may_talk_for_a_named_character(session):
    plan = resolve(player("host"), "bia: falar sacerdote oficio", session.state)
    assert (plan.kind, plan.actor) == ("talk", "bia")


@pytest.mark.parametrize(
    ("phase", "role", "code"),
    [
        ("lobby", "player", "not_started"),
        ("paused", "player", "paused"),
        ("ended", "host", "ended"),
    ],
)
def test_the_phase_of_the_table_decides_who_can_talk(phase, role, code):
    assert policy.phase_refusal(phase, role, "talk")[0] == code
    assert policy.phase_refusal("running", role, "talk") is None
    assert policy.phase_refusal("paused", "host", "talk") is None


def test_the_ai_master_cannot_propose_a_talk(session):
    with pytest.raises(CommandError, match=r"não é uma ação que o mestre possa propor"):
        authorize_proposal(player("player", "bia"), session, "bia: falar ferreiro oficio")


def test_a_talk_is_hidden_from_players_when_the_npc_was_out_of_sight(session):
    after, _ = execute(session, "falar ferreiro oficio")
    assert hidden_events(after.state, after.campaign) == frozenset()
    elsewhere = after.state.events[-1].model_copy(
        update={"data": {**after.state.events[-1].data, "npc_locations": {"ferreiro": "ruinas"}}}
    )
    moved = after.state.model_copy(update={"events": [*after.state.events[:-1], elsewhere]})
    assert hidden_events(moved, after.campaign) == frozenset({len(moved.events) - 1})


# --- o autor decide se a conversa gasta a ação ---------------------------------------------


def _seated(session, acted=None):
    """Bia e Ana na mesa, para o turno não fechar sozinho quando só uma age."""
    bia, ana = player("player", "bia"), player("player", "ana")
    players = {"p1": bia.model_dump(), "p2": ana.model_dump()}
    table = TableMeta.model_validate({"invite_hash": "i", "players": players, "acted": acted or {}})
    return table, bia


def _say(session, table, bia, line):
    request = CommandRequest(line=line, revision=len(session.state.events))
    return apply(session, table, "p1", bia, request)


@pytest.fixture
def two(session):
    return execute(session, 'entrar ana "Ana"')[0]


def test_a_free_topic_does_not_mark_the_action_of_the_turn(two):
    table, bia = _seated(two)
    _, _, after = _say(two, table, bia, "falar ferreiro oficio")
    assert after.acted == {}


def test_a_topic_the_author_made_costly_uses_the_action_of_the_turn(two):
    table, bia = _seated(two)
    _, after_session, after = _say(two, table, bia, "falar ferreiro conversa")
    assert after.acted == {"bia": two.state.turn}
    with pytest.raises(ApiFailure) as twice:
        _say(after_session, after, bia, "testar lutar normal")
    assert twice.value.code == "already_acted"


def test_a_costly_topic_is_refused_to_someone_who_already_acted(two):
    table, bia = _seated(two, {"bia": two.state.turn})
    with pytest.raises(ApiFailure) as acted:
        _say(two, table, bia, "falar ferreiro conversa")
    assert acted.value.code == "already_acted"
    _say(two, table, bia, "falar ferreiro oficio")  # o tópico livre segue valendo


def test_listing_the_topics_is_free_even_after_acting(two):
    table, bia = _seated(two, {"bia": two.state.turn})
    result, _, after = _say(two, table, bia, "falar ferreiro")
    assert "Conversa longa" in result.text
    assert after.acted == table.acted
