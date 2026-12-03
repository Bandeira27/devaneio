"""Cada erro e aviso do editor sabe de qual marco, fato, NPC, recurso ou regra é, sem o app ler a frase."""

import pytest

from devaneio.game import check_campaign_data

STRESS = {"id": "ESTRESSE", "name": "Estresse", "max": 10}
HIDDEN = {"id": "SEGREDO", "name": "Segredo", "max": 3, "visible_to": "host"}
RAISE = {"effect": "change_resource", "target": "each_character", "resource": "ESTRESSE", "by": "1"}


def about(result, *, errors=True):
    """``(tipo, id)`` de cada item citado, para cada erro (ou aviso), na ordem."""
    found = result.errors if errors else result.findings
    return [[(r.kind, r.id) for r in item.about] for item in found]


def check(tmp_path, campaign_data, **changes):
    campaign_data.update(changes)
    return check_campaign_data(campaign_data, tmp_path)


def test_an_npc_error_is_about_that_npc(tmp_path, campaign_data):
    campaign_data["npcs"][0]["location_id"] = "lugar-que-nao-existe"
    assert about(check(tmp_path, campaign_data)) == [[("npc", "ferreiro")]]


def test_a_beat_error_is_about_that_beat(tmp_path, campaign_data):
    campaign_data["beats"][1]["requires"] = ["nao-existe"]
    assert about(check(tmp_path, campaign_data)) == [[("beat", "pista")]]


def test_a_fact_error_is_about_that_fact(tmp_path, campaign_data):
    campaign_data["facts"][0]["about"] = "nao-existe"
    assert about(check(tmp_path, campaign_data)) == [[("fact", "ferreiro-segredo")]]


def test_a_condition_error_in_a_beat_is_about_that_beat(tmp_path, campaign_data):
    campaign_data["beats"][0]["complete_when"] = [{"kind": "at_location", "location_id": "x"}]
    assert about(check(tmp_path, campaign_data)) == [[("beat", "chegada")]]


def test_a_resource_cited_by_a_rule_formula_is_about_the_resource_and_the_rule(
    tmp_path, campaign_data
):
    campaign_data["resources"] = [STRESS, HIDDEN]
    campaign_data["rules"] = [
        {
            "id": "estafa",
            "name": "Estafa",
            "on": {"event": "turn_end"},
            "do": [{**RAISE, "by": "SEGREDO"}],
        }
    ]
    (refs,) = about(check(tmp_path, campaign_data))
    assert ("resource", "SEGREDO") in refs
    assert ("rule", "estafa") in refs
    assert ("resource", "ESTRESSE") not in refs


def test_a_duplicated_resource_id_is_about_that_resource(tmp_path, campaign_data):
    campaign_data["resources"] = [STRESS, {**STRESS, "name": "Outro"}]
    assert ("resource", "ESTRESSE") in about(check(tmp_path, campaign_data))[0]


def test_a_beat_condition_on_a_private_resource_is_about_the_beat_and_the_resource(
    tmp_path, campaign_data
):
    campaign_data["resources"] = [HIDDEN]
    campaign_data["beats"][0]["complete_when"] = [
        {"kind": "resource_at_least", "who": "any_character", "resource": "SEGREDO", "value": 1}
    ]
    (refs,) = about(check(tmp_path, campaign_data))
    assert sorted(refs) == [("beat", "chegada"), ("resource", "SEGREDO")]


def test_a_finding_is_about_the_item_it_starts_with(tmp_path, campaign_data):
    campaign_data["beats"][0]["complete_when"] = [
        {"kind": "check_passed", "skill_id": "nao-existe", "location_id": "vila"}
    ]
    result = check(tmp_path, campaign_data)
    assert [("beat", "chegada")] in about(result, errors=False)


@pytest.mark.parametrize("field", ["errors", "findings"])
def test_an_item_with_a_similar_id_is_not_mixed_up(tmp_path, campaign_data, field):
    campaign_data["beats"][0]["id"] = "pista-velha"
    campaign_data["beats"][1]["id"] = "pista"
    campaign_data["beats"][1]["requires"] = ["nao-existe"]
    result = check(tmp_path, campaign_data)
    assert [("beat", "pista-velha")] not in about(result, errors=field == "errors")
