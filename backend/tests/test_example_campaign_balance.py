"""A campanha de exemplo é jogável por um grupo comum: o confronto não derruba ninguém de cara e há como se recuperar."""

import pytest

from conftest import CAMPAIGN_PATH
from devaneio.engine import add_character, deal_damage, initial_state
from devaneio.game import execute, new_game
from devaneio.rules import RuleSystem, builtin_rules_json
from devaneio.schema import HealEffect, OnBeat, load_campaign

RULES = RuleSystem.model_validate_json(builtin_rules_json("default"))
CAMPAIGN = load_campaign(CAMPAIGN_PATH.read_text(encoding="utf-8"))
VAEL = next(n for n in CAMPAIGN.npcs if n.id == "sacerdote")


def _fresh_character(seed: int):
    state = initial_state(CAMPAIGN, RULES, rng_seed=seed)
    added = add_character(state, CAMPAIGN, RULES, character_id="aria", name="Aria")
    return added.state, added.character


@pytest.mark.parametrize("seed", range(40))
def test_a_default_character_withstands_two_blows_from_vael(seed):
    state, aria = _fresh_character(seed)
    for _ in range(2):
        hit = deal_damage(
            state,
            CAMPAIGN,
            RULES,
            attacker_kind="npc",
            attacker_id=VAEL.id,
            weapon_id=VAEL.weapon_id or RULES.combat.default_weapon,
            target_kind="character",
            target_id="aria",
        )
        state = hit.state
    assert state.characters["aria"].hp > 0, f"hp inicial {aria.hp}"


def test_the_starting_kit_has_a_weapon_the_system_knows():
    weapons = {w.id for w in RULES.weapons}
    assert any(item in weapons for item in CAMPAIGN.starting_kit)


def test_the_confrontation_scene_has_a_way_to_recover():
    heals = [
        rule
        for rule in CAMPAIGN.rules
        if isinstance(rule.on, OnBeat)
        and rule.on.event == "beat_done"
        and any(isinstance(effect, HealEffect) for effect in rule.do)
    ]
    assert heals


def test_finishing_the_clue_in_the_ruins_heals_the_group(tmp_path):
    session = new_game(CAMPAIGN_PATH, tmp_path / "partida.json", seed=3)
    session, _ = execute(session, 'entrar aria "Aria"')
    session, _ = execute(session, "ir floresta")
    session, _ = execute(session, "ir ruinas")
    session, _ = execute(session, "ferir aria 6")
    before = session.state.characters["aria"].hp
    session, _ = execute(session, "marco concluir pista")
    assert session.state.characters["aria"].hp > before
