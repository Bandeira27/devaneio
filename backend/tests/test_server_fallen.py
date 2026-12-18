"""Quem caiu, como a mesa recebe: personagem ou NPC, e se o NPC tem a marca de morte com caveira (#97)."""

import pytest
from pydantic import ValidationError

from conftest import CAMPAIGN_PATH
from devaneio.game import execute, new_game
from devaneio.schema import Campaign
from devaneio.server.models import EventView, FallenView
from devaneio.server.turns import events_view, fallen_of


@pytest.fixture
def session(tmp_path):
    base = new_game(CAMPAIGN_PATH, tmp_path / "p.json", seed=7)
    base, _ = execute(base, 'entrar bia "Bia"')
    return base


def views(session):
    return events_view(session, 0, role="host", own=frozenset())


def last_damage(session):
    return [v for v in views(session) if v.kind == "damage"][-1]


def test_o_npc_nao_marcado_cai_sem_caveira(session):
    state, _ = execute(session, 'ferir ferreiro 99 "a"')
    assert last_damage(state).fallen == FallenView(kind="npc", id="ferreiro", skull=False)


def test_o_npc_marcado_cai_com_caveira(session):
    state, _ = execute(session, 'ferir ferreiro 99 "a"')
    marked = state.campaign.model_copy(
        update={
            "npcs": [
                n.model_copy(update={"death_mark": True}) if n.id == "ferreiro" else n
                for n in state.campaign.npcs
            ]
        }
    )
    state.campaign = Campaign.model_validate(marked.model_dump())
    assert last_damage(state).fallen == FallenView(kind="npc", id="ferreiro", skull=True)


def test_o_personagem_a_zero_cai_sem_caveira_mesmo_que_exista_npc_com_o_mesmo_id(session):
    state, _ = execute(session, 'ferir bia 99 "a"')
    assert last_damage(state).fallen == FallenView(kind="character", id="bia", skull=False)


def test_dano_que_nao_derruba_nao_diz_quem_caiu(session):
    state, _ = execute(session, 'ferir ferreiro 1 "a"')
    assert last_damage(state).fallen is None


def test_so_o_dano_que_derruba_diz_quem_caiu(session):
    state, _ = execute(session, 'ferir bia 99 "a"')
    assert [v.fallen for v in views(state) if v.kind != "damage"] == [None] * (
        len(views(state)) - 1
    )


def test_dado_ruim_no_evento_nao_quebra(session):
    state, _ = execute(session, 'ferir ferreiro 99 "a"')
    event = state.state.events[-1]
    broken = event.model_copy(update={"data": {**event.data, "target_id": 7}})
    assert fallen_of(broken, state.campaign) is None
    unknown = event.model_copy(update={"data": {**event.data, "target_id": "ninguem"}})
    assert fallen_of(unknown, state.campaign) == FallenView(kind="npc", id="ninguem", skull=False)


def test_a_visao_do_evento_aceita_so_personagem_ou_npc():
    base = {"index": 0, "turn": 1, "kind": "damage", "text": "t", "prose": "p"}
    assert EventView(**base).fallen is None
    with pytest.raises(ValidationError):
        EventView(**base, fallen={"kind": "monstro", "id": "x", "skull": False})
