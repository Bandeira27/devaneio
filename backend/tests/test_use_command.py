"""O comando `usar`: lista, escolha do alvo, ação do anfitrião, gasto da ação principal e a trava das regras."""

import json

import pytest

from conftest import CAMPAIGN_PATH
from devaneio.engine import rule_runner
from devaneio.game import CommandError, execute, format_output, new_game
from devaneio.game.solo import spent_action
from devaneio.schema import Action

MANA = {"id": "MANA", "name": "Mana", "max": 10, "default": 5}
SPELL = {
    "id": "feitico",
    "name": "Lançar feitiço",
    "description": "Um feitiço de dano.",
    "param": "npc",
    "steps": [
        {"effect": "change_resource", "target": "actor", "resource": "MANA", "by": "-1"},
        {"effect": "damage", "target": "param", "amount": "2"},
    ],
}
PUNISH = {
    "id": "punir",
    "name": "Punir o grupo",
    "role": "host",
    "steps": [{"effect": "damage", "target": "each_character", "amount": "1"}],
}


def start(tmp_path, *, actions=(SPELL, PUNISH), rules=()):
    data = json.loads(CAMPAIGN_PATH.read_text(encoding="utf-8"))
    data["resources"] = [MANA]
    data["rules"] = list(rules)
    data["actions"] = list(actions)
    path = tmp_path / "campanha.json"
    path.write_text(json.dumps(data), encoding="utf-8")
    session = new_game(path, tmp_path / "p.json", seed=7)
    session, _ = execute(session, 'entrar aria "Aria" FOR=3 AGI=1')
    return session


def test_use_without_arguments_lists_the_actions_and_changes_nothing(tmp_path):
    session = start(tmp_path)
    after, text = execute(session, "usar")
    assert after.state is session.state
    assert "feitico" in text
    assert "Lançar feitiço" in text
    assert "Um feitiço de dano." in text
    assert "punir" in text


def test_use_runs_the_action_on_the_chosen_target(tmp_path):
    session = start(tmp_path)
    hp = session.state.npcs["ferreiro"].hp
    after, text = execute(session, "usar feitico ferreiro")
    assert after.state.characters["aria"].resources["MANA"] == 4
    assert after.state.npcs["ferreiro"].hp == hp - 2
    assert text.splitlines()[0] == "Aria usou Lançar feitiço em Bram."


def test_use_takes_the_actor_prefix_like_the_other_commands(tmp_path):
    session = start(tmp_path)
    session, _ = execute(session, 'entrar zed "Zed"')
    after, _ = execute(session, "zed: usar feitico ferreiro")
    assert after.state.characters["zed"].resources["MANA"] == 4
    assert after.state.characters["aria"].resources["MANA"] == 5
    with pytest.raises(CommandError, match="vários personagens"):
        execute(session, "usar feitico ferreiro")


def test_a_host_action_needs_no_character(tmp_path):
    session = start(tmp_path)
    session, _ = execute(session, 'entrar zed "Zed"')
    hp = session.state.characters["aria"].hp
    after, text = execute(session, "usar punir")
    assert after.state.characters["aria"].hp == hp - 1
    assert after.state.characters["zed"].hp == session.state.characters["zed"].hp - 1
    assert text.splitlines()[0] == "O anfitrião usou Punir o grupo."


def test_an_unknown_action_or_a_wrong_target_is_a_command_error(tmp_path):
    session = start(tmp_path)
    with pytest.raises(CommandError, match="'dancar' não existe"):
        execute(session, "usar dancar")
    with pytest.raises(CommandError, match="pede um alvo"):
        execute(session, "usar feitico")
    with pytest.raises(CommandError, match="não está aqui"):
        execute(session, "usar feitico sacerdote")
    with pytest.raises(CommandError, match="uso: usar"):
        execute(session, "usar feitico ferreiro extra")


def test_the_system_actions_come_before_the_campaigns_in_the_list(tmp_path):
    session = start(tmp_path)
    system_action = {**PUNISH, "id": "do-sistema", "name": "Do sistema"}
    session.rules.actions.append(Action.model_validate(system_action))
    _, text = execute(session, "usar")
    assert text.index("do-sistema") < text.index("feitico")


def test_a_player_action_spends_the_main_action_and_a_host_one_does_not(tmp_path):
    session = start(tmp_path)
    assert spent_action(session, "usar feitico ferreiro", actor="aria") == "aria"
    assert spent_action(session, "aria: usar feitico ferreiro") == "aria"
    assert spent_action(session, "usar punir") is None
    assert spent_action(session, "usar") is None  # a listagem não gasta nada
    assert spent_action(session, "usar dancar") is None  # o que não existe, o execute recusa


def test_the_help_lists_the_command(tmp_path):
    _, text = execute(start(tmp_path), "ajuda")
    assert "  usar" in text


GAIN = {"effect": "give_item", "target": "actor", "item": "pedra"}
ECHO = {
    "id": "eco",
    "name": "Eco",
    "on": {"event": "item_gained"},
    "do": [{"effect": "give_item", "target": "actor", "item": "areia"}],
    "cycle_ack": {"cycle": ["eco"], "reason": "cada origem dispara a regra uma só vez"},
}


def test_the_events_of_the_action_count_in_the_rule_budget(tmp_path, monkeypatch):
    monkeypatch.setattr(rule_runner, "MAX_EVENTS", 20)
    many = {"id": "garimpar", "name": "Garimpar", "steps": [GAIN] * 16}
    session = start(tmp_path, actions=(many,), rules=(ECHO,))
    after, _ = execute(session, "usar garimpar")
    assert any(e.kind == "rule_limit" for e in after.state.events)
    # a mesma cascata sem a ação (16 itens dados por comandos) cabe no orçamento: o gasto da ação é o que a trava conta
    fewer = {"id": "garimpar", "name": "Garimpar", "steps": [GAIN] * 3}
    session = start(tmp_path, actions=(fewer,), rules=(ECHO,))
    after, _ = execute(session, "usar garimpar")
    assert not any(e.kind == "rule_limit" for e in after.state.events)


def test_the_narration_says_who_used_what_on_whom(tmp_path):
    session = start(tmp_path)
    after, text = execute(session, "usar feitico ferreiro")
    prose = format_output(session.narrator, session.state, after.state, text)
    assert (
        "Aria recorre a Lançar feitiço em Bram." in prose
        or "Aria faz valer Lançar feitiço em Bram." in prose
    )
    host, text = execute(session, "usar punir")
    assert "O anfitrião" in format_output(session.narrator, session.state, host.state, text)
