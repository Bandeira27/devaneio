"""O encaixe de um personagem da biblioteca numa mesa: o que vai, o que fica de fora e por quê (função pura)."""

import pytest

from devaneio.engine import MAX_INVENTORY, SavedCharacter, fit_saved_character
from devaneio.schema import Campaign

FIELDS = [
    {"id": "classe", "name": "Classe", "kind": "choice", "options": ["Guerreiro", "Ladino"]},
    {"id": "alcunha", "name": "Alcunha", "kind": "text", "max_length": 10},
    {"id": "historia", "name": "História", "kind": "note"},
    {"id": "tramas", "name": "Tramas", "kind": "text", "visible_to": "host"},
]


@pytest.fixture
def campaign(campaign_data):
    campaign_data["sheet"] = FIELDS
    return Campaign.model_validate(campaign_data)


def saved(rules, **changes):
    base = {
        "name": "Aria",
        "system_id": rules.id,
        "attributes": {a.id: a.max for a in rules.attributes},
        "sheet": {"classe": "Ladino", "alcunha": "Sombra"},
        "inventory": ["corda", "lanterna"],
    }
    return SavedCharacter(**(base | changes))


def test_the_same_system_carries_attributes_sheet_and_items(rules, campaign):
    fit = fit_saved_character(saved(rules), rules, campaign, host=False)
    assert fit.name == "Aria"
    assert fit.attributes == {a.id: a.max for a in rules.attributes}
    assert fit.sheet == {"classe": "Ladino", "alcunha": "Sombra"}
    assert fit.inventory == ["corda", "lanterna"]
    assert fit.left_out == []


def test_another_system_leaves_the_attributes_out_and_says_so(rules, campaign):
    fit = fit_saved_character(saved(rules, system_id="outro"), rules, campaign, host=False)
    assert fit.attributes == {}
    assert fit.name == "Aria"
    assert fit.sheet["classe"] == "Ladino"
    assert any("atributos" in line.lower() and "sistema" in line for line in fit.left_out)


def test_attributes_outside_the_limits_are_left_out(rules, campaign):
    first = rules.attributes[0]
    bad = {a.id: a.default for a in rules.attributes} | {first.id: first.max + 1}
    fit = fit_saved_character(saved(rules, attributes=bad), rules, campaign, host=False)
    assert fit.attributes == {}
    assert any("atributos" in line.lower() for line in fit.left_out)


def test_attributes_the_system_does_not_have_are_left_out(rules, campaign):
    fit = fit_saved_character(saved(rules, attributes={"magia": 3}), rules, campaign, host=False)
    assert fit.attributes == {}


def test_a_field_the_campaign_lacks_or_cannot_hold_is_left_out_with_its_name(rules, campaign):
    values = {"classe": "Mago", "alcunha": "um nome longo demais", "sumiu": "x", "historia": "ok"}
    fit = fit_saved_character(saved(rules, sheet=values), rules, campaign, host=False)
    assert fit.sheet == {"historia": "ok"}
    text = " ".join(fit.left_out)
    for expected in ("Classe", "Alcunha", "sumiu"):
        assert expected in text


def test_a_field_the_player_cannot_see_is_never_carried(rules, campaign):
    values = {"tramas": "segredo do mestre"}
    assert fit_saved_character(saved(rules, sheet=values), rules, campaign, host=False).sheet == {}
    assert (
        fit_saved_character(saved(rules, sheet=values), rules, campaign, host=True).sheet == values
    )


def test_weapons_of_the_system_are_left_out_of_the_bag(rules, campaign):
    weapon = rules.weapons[0]
    items = ["corda", weapon.name.upper(), weapon.id]
    fit = fit_saved_character(saved(rules, inventory=items), rules, campaign, host=False)
    assert fit.inventory == ["corda"]
    assert len([line for line in fit.left_out if "arma" in line]) == 2


def test_the_bag_is_cut_at_the_ceiling_and_says_so(rules, campaign):
    items = [f"item {n}" for n in range(MAX_INVENTORY + 3)]
    fit = fit_saved_character(saved(rules, inventory=items), rules, campaign, host=False)
    assert len(fit.inventory) == MAX_INVENTORY
    assert any("inventário" in line for line in fit.left_out)
