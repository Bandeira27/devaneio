"""As habilidades que a campanha oferece para teste (`test_skills`): o autor escolhe, o servidor e o motor respeitam."""

from dataclasses import replace

import pytest
from pydantic import ValidationError

from conftest import CAMPAIGN_PATH
from devaneio.engine import add_character, initial_state
from devaneio.game import execute, new_game
from devaneio.game.commands import CommandError
from devaneio.llm import build_context
from devaneio.rules import validate_campaign_against_rules
from devaneio.schema import Campaign
from devaneio.server.models import RulesView


def with_skills(campaign: Campaign, *skills: str) -> Campaign:
    return campaign.model_copy(update={"test_skills": list(skills)})


def test_campanha_antiga_oferece_todas_as_habilidades(campaign) -> None:
    assert campaign.test_skills == []


def test_ids_repetidos_nao_valem(campaign_data) -> None:
    with pytest.raises(ValidationError, match="repetid"):
        Campaign.model_validate({**campaign_data, "test_skills": ["saber", "saber"]})


def test_habilidade_que_o_sistema_nao_tem_e_erro(campaign, rules) -> None:
    broken = with_skills(campaign, "persuadir", "magia")
    assert validate_campaign_against_rules(broken, rules) == [
        "test_skills: habilidade 'magia' não existe no sistema"
    ]


def test_habilidades_do_sistema_passam(campaign, rules) -> None:
    ok = with_skills(campaign, "persuadir", "investigar")
    assert validate_campaign_against_rules(ok, rules) == []


def test_a_visao_das_regras_so_traz_as_habilidades_escolhidas(rules) -> None:
    everything = RulesView.of(rules, [])
    chosen = RulesView.of(rules, [], test_skills=["investigar", "persuadir"])
    assert len(everything.skills) == len(rules.skills)
    assert [s.id for s in chosen.skills] == ["investigar", "persuadir"]  # na ordem do sistema


def test_o_catalogo_do_mestre_de_ia_so_traz_as_habilidades_escolhidas(campaign, rules) -> None:
    state = add_character(
        initial_state(campaign, rules, 1), campaign, rules, character_id="aria", name="Aria"
    ).state
    context = build_context(with_skills(campaign, "persuadir"), rules, state, "aria")
    assert [s["id"] for s in context["catalogo"]["habilidades"]] == ["persuadir"]


def test_testar_fora_da_lista_e_recusado_sem_mudar_nada(tmp_path) -> None:
    session = new_game(CAMPAIGN_PATH, tmp_path / "p.json", seed=7)
    session, _ = execute(session, 'entrar aria "Aria"')
    session = replace(session, campaign=with_skills(session.campaign, "persuadir"))
    events = len(session.state.events)
    with pytest.raises(CommandError, match=r"'saber' não está entre as habilidades"):
        execute(session, "testar saber normal")
    assert len(session.state.events) == events


def test_testar_dentro_da_lista_e_sem_lista_segue_valendo(tmp_path) -> None:
    session = new_game(CAMPAIGN_PATH, tmp_path / "p.json", seed=7)
    session, _ = execute(session, 'entrar aria "Aria"')
    chosen = replace(session, campaign=with_skills(session.campaign, "saber"))
    _, text = execute(chosen, "testar saber normal")
    assert "testa Saber" in text
    unlimited = replace(session, campaign=with_skills(session.campaign))
    _, text = execute(unlimited, "testar resistir normal")  # sem lista, todas valem
    assert "testa Resistir" in text
