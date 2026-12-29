"""Depois de cada comando, regras, marcos e fatos se acomodam (``game/commands/settle.py``)."""

import json

import pytest

from devaneio.engine import MAX_STEPS
from devaneio.game import execute, load_game, new_game, save_game

STRESS = {"id": "STRESS", "name": "Estresse", "max": 10}


@pytest.fixture
def play(tmp_path, campaign_data):
    """Uma função que começa uma partida com as regras dadas e um personagem, e roda comandos."""

    def start(*rules, resources=(STRESS,)):
        campaign_data["resources"] = list(resources)
        campaign_data["rules"] = list(rules)
        path = tmp_path / "campanha.json"
        path.write_text(json.dumps(campaign_data), encoding="utf-8")
        session = new_game(path, tmp_path / "partida.json", seed=7)
        session, _ = execute(session, 'entrar aria "Aria"')
        return session

    return start


def run(session, *lines):
    text = ""
    for line in lines:
        session, text = execute(session, line)
    return session, text


def kinds_after(session, before):
    return [e.kind for e in session.state.events[before:]]


def test_a_rule_reacts_to_a_beat_the_director_activated(play):
    pista = {
        "id": "pista",
        "name": "Pista",
        "on": {"event": "beat_activated", "beat_id": "pista"},
        "do": [{"effect": "give_item", "target": "each_character", "item": "mapa"}],
    }
    session = play(pista)
    session, _ = run(session, "ir floresta")
    before = len(session.state.events)
    session, text = run(session, "ir ruinas")
    assert kinds_after(session, before)[:3] == ["move", "beat_activated", "item_gained"]
    assert "Aria recebe mapa" in text
    assert "mapa" in session.state.characters["aria"].inventory


def test_a_rule_change_can_activate_a_beat_that_fires_another_rule(play, campaign_data):
    campaign_data["beats"][1]["activate_when"] = [
        {"kind": "resource_at_least", "who": "any_character", "resource": "STRESS", "value": 1}
    ]
    medo = {
        "id": "medo",
        "name": "Medo",
        "on": {"event": "move", "to_location_id": "floresta"},
        "do": [
            {
                "effect": "change_resource",
                "target": "each_character",
                "resource": "STRESS",
                "by": "1",
            }
        ],
    }
    pista = {
        "id": "pista",
        "name": "Pista",
        "on": {"event": "beat_activated", "beat_id": "pista"},
        "do": [{"effect": "give_item", "target": "each_character", "item": "mapa"}],
    }
    session = play(medo, pista)
    before = len(session.state.events)
    session, _ = run(session, "ir floresta")
    assert kinds_after(session, before) == [
        "move",
        "resource_changed",
        "beat_activated",
        "item_gained",
    ]


def test_end_of_turn_rules_run_and_beats_rerun_only_if_a_rule_changed_something(
    play, campaign_data
):
    campaign_data["beats"][1]["activate_when"] = [{"kind": "turn_at_least", "turn": 1}]
    cansaco = {
        "id": "cansaco",
        "name": "Cansaço",
        "on": {"event": "turn_end"},
        "do": [
            {
                "effect": "change_resource",
                "target": "each_character",
                "resource": "STRESS",
                "by": "1",
            }
        ],
    }
    quiet = play()
    before = len(quiet.state.events)
    quiet, _ = run(quiet, "fim")
    assert "beat_activated" not in kinds_after(quiet, before)  # sem regra, o fim não repassa marcos
    busy = play(cansaco)
    before = len(busy.state.events)
    busy, _ = run(busy, "fim")
    assert busy.state.characters["aria"].resources["STRESS"] == 1
    assert kinds_after(busy, before)[-2:] == ["resource_changed", "beat_activated"]


def test_a_campaign_without_rules_plays_as_before(play):
    session = play(resources=())
    before = len(session.state.events)
    session, _ = run(session, "ir floresta", "ir ruinas")
    assert kinds_after(session, before) == ["move", "move", "beat_activated"]


def test_the_lock_counts_the_whole_action_and_stops_the_settling(play, campaign_data):
    # 50 regras sobre a ida às ruínas; a ida ativa a pista, e 51 regras sobre a pista passam da
    # trava na segunda volta (a conta é da ação toda). Depois da trava, nem marcos nem fatos
    # correm: o fato que o Estresse revelaria fica guardado.
    campaign_data["facts"][1]["reveal_when"] = [
        {"kind": "resource_at_least", "who": "any_character", "resource": "STRESS", "value": 1}
    ]
    half = MAX_STEPS // 2
    on_move = [
        {
            "id": f"m{i}",
            "name": f"M{i}",
            "on": {"event": "move", "to_location_id": "ruinas"},
            "do": [{"effect": "give_item", "target": "each_character", "item": "x"}],
        }
        for i in range(half)
    ]
    on_beat = [
        {
            "id": f"p{i}",
            "name": f"P{i}",
            "on": {"event": "beat_activated", "beat_id": "pista"},
            "do": [
                {
                    "effect": "change_resource",
                    "target": "each_character",
                    "resource": "STRESS",
                    "by": "1",
                }
            ],
        }
        for i in range(MAX_STEPS - half + 1)
    ]
    session = play(*on_move, *on_beat, resources=({**STRESS, "max": 500},))
    session, _ = run(session, "ir floresta")
    before = len(session.state.events)
    session, text = run(session, "ir ruinas")
    kinds = kinds_after(session, before)
    assert kinds.count("item_gained") == half
    assert kinds.count("beat_activated") == 1
    assert kinds.count("resource_changed") == MAX_STEPS - half
    assert kinds[-1] == "rule_limit"
    assert "reveal" not in kinds
    assert "As regras pararam aqui" in text


def test_the_second_pass_does_not_give_the_cascade_a_new_origin(play, campaign_data):
    # 'laco' sobe o Estresse de quem mudou: dispara uma vez pela origem (o comando). O marco que
    # o Estresse 2 ativa faz a história dar outra volta, que só olha o que o marco gerou.
    campaign_data["beats"][1]["activate_when"] = [
        {"kind": "resource_at_least", "who": "any_character", "resource": "STRESS", "value": 2}
    ]
    laco = {
        "id": "laco",
        "name": "Laço",
        "on": {"event": "resource_changed", "resource": "STRESS"},
        "do": [{"effect": "change_resource", "target": "actor", "resource": "STRESS", "by": "1"}],
        "cycle_ack": {"cycle": ["laco"], "reason": "uma vez por origem"},
    }
    session = play(laco)
    before = len(session.state.events)
    session, _ = run(session, "mudar aria STRESS 1")
    assert session.state.characters["aria"].resources["STRESS"] == 2
    assert kinds_after(session, before) == [
        "resource_changed",
        "resource_changed",
        "beat_activated",
    ]


# --- a regra que testa -----------------------------------------------------------------


@pytest.fixture
def play_checks(tmp_path, campaign_data, play):
    """Como ``play``, num sistema do autor que estende o padrão com dificuldades que decidem o teste sozinhas."""
    system = {
        "id": "meu",
        "extends": "default",
        "name": "Meu",
        "difficulties": [
            {"id": "certa", "name": "Certa", "value": -100},
            {"id": "impossivel", "name": "Impossível", "value": 100},
        ],
    }
    (tmp_path / "sistemas").mkdir()
    (tmp_path / "sistemas" / "meu.json").write_text(json.dumps(system), encoding="utf-8")
    campaign_data["rules_id"] = "meu"
    return play


def ambush(difficulty, on_pass=(), on_fail=()):
    return {
        "id": "emboscada",
        "name": "Emboscada",
        "on": {"event": "move", "to_location_id": "floresta"},
        "do": [
            {
                "effect": "check",
                "target": "each_character",
                "skill": "lutar",
                "difficulty": difficulty,
                "on_pass": list(on_pass),
                "on_fail": list(on_fail),
            }
        ],
    }


@pytest.mark.parametrize(
    ("difficulty", "expected"),
    [("certa", ["move", "check", "beat_activated"]), ("impossivel", ["move", "check"])],
)
def test_a_check_asked_by_a_rule_counts_for_a_beat_in_the_same_command(
    play_checks, campaign_data, difficulty, expected
):
    campaign_data["beats"][1]["activate_when"] = [{"kind": "check_passed", "skill_id": "lutar"}]
    session = play_checks(ambush(difficulty))
    before = len(session.state.events)
    session, text = run(session, "ir floresta")
    assert kinds_after(session, before) == expected
    assert "Aria testa Lutar" in text


def test_a_beat_a_rule_check_unlocked_fires_its_own_rules(play_checks, campaign_data):
    campaign_data["beats"][1]["activate_when"] = [{"kind": "check_passed", "skill_id": "lutar"}]
    pista = {
        "id": "pista",
        "name": "Pista",
        "on": {"event": "beat_activated", "beat_id": "pista"},
        "do": [{"effect": "give_item", "target": "each_character", "item": "mapa"}],
    }
    session = play_checks(ambush("certa"), pista)
    session, _ = run(session, "ir floresta")
    assert session.state.characters["aria"].inventory == ["mapa"]


def test_a_saved_game_goes_on_with_the_same_dice(play, tmp_path):
    by = {"effect": "change_resource", "target": "actor", "resource": "STRESS", "by": "1d4"}
    session = play(ambush("normal", on_pass=[by], on_fail=[by]))
    session, _ = run(session, 'entrar zed "Zed"', "ir floresta", "ir vila")
    save_game(session)
    reopened = load_game(tmp_path / "partida.json")
    assert reopened.campaign == session.campaign
    straight, _ = run(session, "ir floresta")
    resumed, _ = run(reopened, "ir floresta")
    assert resumed.state == straight.state
    assert kinds_after(resumed, len(session.state.events)).count("check") == 2


# --- marcos, fatos e regras por item, humor, atributo, fato e ponto do marco -----------------


def giving(rule_id, on, item, *, target="each_character", when=()):
    return {
        "id": rule_id,
        "name": rule_id,
        "on": on,
        "when": list(when),
        "do": [{"effect": "give_item", "target": target, "item": item}],
    }


def test_a_found_item_unlocks_a_beat_in_the_same_command(play, campaign_data):
    campaign_data["beats"][1]["activate_when"] = [
        {"kind": "carries_item", "who": "any_character", "item": "mapa"}
    ]
    session = play(giving("achado", {"event": "move", "to_location_id": "floresta"}, "mapa"))
    assert session.state.beats["pista"] == "pending"
    before = len(session.state.events)
    session, _ = run(session, "ir floresta")
    assert kinds_after(session, before) == ["move", "item_gained", "beat_activated"]


def test_a_failed_beat_reveals_a_fact_that_unlocks_another_beat(play, campaign_data):
    campaign_data["facts"][0]["reveal_when"] = [{"kind": "beat_failed", "beat_id": "chegada"}]
    campaign_data["beats"][1]["activate_when"] = [
        {"kind": "fact_revealed", "fact_id": "ferreiro-segredo"}
    ]
    session = play()
    before = len(session.state.events)
    session, _ = run(session, "marco falhar chegada")
    assert kinds_after(session, before) == ["beat_failed", "reveal", "beat_activated"]
    assert session.state.beats["pista"] == "active"


def test_a_rule_that_angers_an_npc_reveals_the_fact_that_waits_for_it(play, campaign_data):
    campaign_data["facts"][0]["reveal_when"] = [{"kind": "npc_hostile", "npc_id": "ferreiro"}]
    anger = {
        "id": "ofensa",
        "name": "Ofensa",
        "on": {"event": "beat_failed", "beat_id": "chegada"},
        "do": [{"effect": "change_disposition", "target": "npc", "npc_id": "ferreiro", "by": "-9"}],
    }
    session = play(anger)
    assert session.state.revealed_facts == {}
    session, _ = run(session, "marco falhar chegada")
    assert set(session.state.revealed_facts) == {"ferreiro-segredo"}


def test_a_strong_character_joining_activates_the_beat_that_waits_for_one(play, campaign_data):
    campaign_data["beats"][1]["activate_when"] = [
        {"kind": "attribute_at_least", "who": "any_character", "attribute": "FOR", "value": 3}
    ]
    session = play()
    assert session.state.beats["pista"] == "pending"
    session, _ = run(session, 'entrar zed "Zed" FOR=3 AGI=1')
    assert session.state.beats["pista"] == "active"


def test_a_rule_on_the_actor_only_fires_for_who_carries_the_item(play):
    carries = {"kind": "carries_item", "who": "actor", "item": "mapa"}
    session = play(
        giving("achado", {"event": "beat_failed"}, "mapa"),
        giving("rasgado", {"event": "damage"}, "retalho", target="actor", when=[carries]),
    )
    session, _ = run(session, "marco falhar chegada", 'entrar zed "Zed"', "ferir zed 1")
    assert session.state.characters["zed"].inventory == []
    session, _ = run(session, "ferir aria 1")
    assert session.state.characters["aria"].inventory == ["mapa", "retalho"]
    assert session.state.characters["zed"].inventory == []


def test_a_beat_that_waits_for_a_fact_of_the_opening_starts_with_the_game(tmp_path, campaign_data):
    campaign_data["facts"][0]["reveal_when"] = [{"kind": "at_location", "location_id": "vila"}]
    campaign_data["beats"][0]["activate_when"] = [
        {"kind": "fact_revealed", "fact_id": "ferreiro-segredo"}
    ]
    path = tmp_path / "campanha.json"
    path.write_text(json.dumps(campaign_data), encoding="utf-8")
    session = new_game(path, tmp_path / "partida.json", seed=7)
    assert session.state.beats["chegada"] == "active"
