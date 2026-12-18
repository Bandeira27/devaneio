"""`usar` na mesa e no mestre de IA: o papel vem da ação, o alvo é o que o jogador vê, o LLM só propõe o que o autor liberou."""

import json
from dataclasses import replace

import pytest

from conftest import CAMPAIGN_PATH
from devaneio.engine import add_character, initial_state
from devaneio.game import CommandError, Player, execute, new_game, run_freeform
from devaneio.llm import (
    UseAction,
    build_context,
    build_messages,
    parse_proposal,
    to_command,
)
from devaneio.schema import Action
from devaneio.server import policy
from devaneio.server.errors import ApiFailure
from devaneio.server.turns import authorize_proposal, resolve
from fakes import ScriptedClient

SPELL = {
    "id": "feitico",
    "name": "Lançar feitiço",
    "param": "npc",
    "llm": True,
    "steps": [{"effect": "damage", "target": "param", "amount": "1"}],
}
PRAYER = {
    "id": "prece",
    "name": "Fazer uma prece",
    "steps": [{"effect": "heal", "target": "actor", "amount": "1"}],
}
PUNISH = {
    "id": "punir",
    "name": "Punir o grupo",
    "role": "host",
    "steps": [{"effect": "damage", "target": "each_character", "amount": "1"}],
}
ACTIONS = [Action.model_validate(a) for a in (SPELL, PRAYER, PUNISH)]


@pytest.mark.parametrize(
    ("args", "kind"),
    [
        (["feitico", "ferreiro"], "action"),
        (["prece"], "action"),
        (["punir"], "host"),
        ([], "host"),  # a lista mostra as ações do anfitrião também
        (["dancar"], "host"),  # id que não existe: nada que um jogador possa ver
    ],
)
def test_use_takes_the_role_of_the_chosen_action(args, kind):
    assert policy.classify("usar", args, ACTIONS) == kind


def test_the_other_commands_do_not_depend_on_the_actions():
    assert policy.classify("ir", ["floresta"], ACTIONS) == "action"
    assert policy.classify("ficha") == "read"
    assert policy.classify("usar") == "host"  # sem ações conhecidas, nada é de jogador


def _player(role="player", characters=("aria",)):
    return Player(name="x", role=role, character_ids=list(characters))


@pytest.fixture
def mesa(campaign, rules):
    state = initial_state(campaign, rules, 7)
    state = add_character(state, campaign, rules, character_id="aria", name="Aria").state
    return state


def test_a_player_uses_a_player_action_but_not_a_host_one(mesa):
    plan = resolve(_player(), "usar feitico ferreiro", mesa, ACTIONS)
    assert (plan.kind, plan.actor, plan.line) == ("action", "aria", "aria: usar feitico ferreiro")
    with pytest.raises(ApiFailure) as refused:
        resolve(_player(), "usar punir", mesa, ACTIONS)
    assert refused.value.status == 403
    assert resolve(_player("host", ()), "usar punir", mesa, ACTIONS).kind == "host"


def test_a_player_cannot_aim_at_an_npc_that_is_not_here(mesa):
    with pytest.raises(ApiFailure) as refused:
        resolve(_player(), "usar feitico sacerdote", mesa, ACTIONS)
    assert refused.value.message == "npc 'sacerdote' não está aqui"
    host = resolve(_player("host", ("aria",)), "usar feitico sacerdote", mesa, ACTIONS)
    assert host.kind == "action"


# --- o mestre de IA ---------------------------------------------------------------


def test_the_use_proposal_becomes_a_use_command():
    raw = json.dumps({"actions": [{"kind": "use", "action": "feitico", "target": "ferreiro"}]})
    (action,) = parse_proposal(raw).actions
    assert isinstance(action, UseAction)
    assert to_command(action, "aria") == "aria: usar feitico ferreiro"
    bare = UseAction(kind="use", action="prece")
    assert to_command(bare, "aria") == "aria: usar prece"


def test_an_id_that_could_smuggle_a_command_is_refused():
    raw = json.dumps({"actions": [{"kind": "use", "action": "prece; fim"}]})
    with pytest.raises(ValueError, match="action"):
        parse_proposal(raw)


def _game(tmp_path, actions=(SPELL, PRAYER, PUNISH)):
    data = json.loads(CAMPAIGN_PATH.read_text(encoding="utf-8"))
    data["actions"] = list(actions)
    path = tmp_path / "c.json"
    path.write_text(json.dumps(data), encoding="utf-8")
    session = new_game(path, tmp_path / "p.json", seed=7)
    session, _ = execute(session, 'entrar aria "Aria" FOR=3 AGI=1')
    return session


def _say(session, *actions):
    reply = json.dumps({"actions": list(actions), "say": ""})
    client = ScriptedClient(reply, reply)  # uma recusa ganha mais uma tentativa
    return run_freeform(replace(session, llm=client), "faço magia", actor="aria")


def test_the_llm_proposes_only_the_actions_the_author_released(tmp_path):
    session = _game(tmp_path)
    result = _say(session, {"kind": "use", "action": "feitico", "target": "ferreiro"})
    assert result.commands == ("usar feitico ferreiro",)
    assert result.session.state.npcs["ferreiro"].hp < session.state.npcs["ferreiro"].hp
    for refused in ("prece", "punir", "inexistente"):
        with pytest.raises(CommandError, match="o mestre pode propor"):
            _say(_game(tmp_path), {"kind": "use", "action": refused})


def test_the_prompt_lists_only_the_released_actions(campaign, rules, tmp_path):
    session = _game(tmp_path)
    state = session.state
    context = build_context(session.campaign, session.rules, state, "aria")
    assert context["catalogo"]["acoes"] == [
        {"id": "feitico", "nome": "Lançar feitiço", "alvo": "npc", "descricao": ""}
    ]
    messages = build_messages(session.campaign, session.rules, state, "aria", "olho")
    assert '"kind": "use"' in messages[0]["content"]
    plain = build_context(campaign, rules, state, "aria")
    assert "acoes" not in plain["catalogo"]


def test_a_proposed_use_passes_the_players_policy(tmp_path):
    session = _game(tmp_path)
    with pytest.raises(CommandError, match="anfitrião"):
        authorize_proposal(_player(), session, "aria: usar punir")
    authorize_proposal(_player(), session, "aria: usar feitico ferreiro")
