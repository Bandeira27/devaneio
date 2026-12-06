"""O jogador mexe na própria ficha: texto dos campos e inventário, sem disparar regra nem se dar arma."""

import pytest

from devaneio.engine import (
    EngineError,
    RuleBudget,
    add_character,
    apply_rules,
    edit_inventory,
    edit_sheet,
    give_item,
    initial_state,
    take_item,
)
from devaneio.schema import Campaign

FIELDS = [
    {"id": "classe", "name": "Classe", "kind": "choice", "options": ["Guerreiro", "Ladino"]},
    {"id": "alcunha", "name": "Alcunha", "kind": "text"},
    {"id": "historia", "name": "História", "kind": "note"},
    {"id": "curto", "name": "Curto", "kind": "text", "max_length": 5},
    {"id": "tramas", "name": "Tramas", "kind": "text", "visible_to": "host"},
]
ALLOWED = {"classe", "alcunha", "historia", "curto"}  # o que um jogador comum pode escrever


@pytest.fixture
def made(campaign_data, rules):
    campaign_data["sheet"] = FIELDS
    campaign_data["starting_kit"] = ["corda", "punhos"]
    campaign = Campaign.model_validate(campaign_data)
    state = initial_state(campaign, rules, 5)
    state = add_character(state, campaign, rules, character_id="aria", name="Aria").state
    return campaign, state


def sheet(made, rules=None, **values):
    campaign, state = made
    return edit_sheet(state, campaign, character_id="aria", values=values, allowed=ALLOWED)


# --- texto dos campos --------------------------------------------------------------------


def test_setting_values_writes_them_and_logs_one_generic_event(made):
    _, state = made
    result = sheet(made, classe="Ladino", alcunha="Sombra")
    assert result.state.characters["aria"].sheet == {"classe": "Ladino", "alcunha": "Sombra"}
    event = result.state.events[-1]
    assert (event.kind, event.text) == ("character_edited", "Aria atualizou a ficha.")
    assert event.data == {"character_id": "aria"}  # nem o valor nem o campo: o feed é de todos
    assert result.text == event.text
    assert state.characters["aria"].sheet == {}  # a entrada não muda


def test_only_the_fields_sent_change_and_an_empty_value_clears(made):
    first = sheet(made, classe="Ladino", alcunha="Sombra").state
    campaign, _ = made
    second = edit_sheet(
        first, campaign, character_id="aria", values={"alcunha": ""}, allowed=ALLOWED
    )
    assert second.state.characters["aria"].sheet == {"classe": "Ladino"}


def test_saying_nothing_new_changes_nothing_and_logs_nothing(made):
    campaign, state = made
    assert sheet(made, alcunha="").state is state  # limpar o que já está vazio
    same = sheet(made, classe="Ladino").state
    again = edit_sheet(
        same, campaign, character_id="aria", values={"classe": "Ladino"}, allowed=ALLOWED
    )
    assert again.state is same
    assert again.text == ""


def test_a_field_that_does_not_exist_or_that_the_writer_cannot_see_is_refused_alike(made):
    with pytest.raises(EngineError) as unknown:
        sheet(made, fantasma="x")
    with pytest.raises(EngineError) as hidden:
        sheet(made, tramas="x")  # só o anfitrião lê e escreve
    assert "fantasma" in str(unknown.value)
    assert str(hidden.value) == str(unknown.value).replace("fantasma", "tramas")


def test_a_choice_must_be_one_of_the_options(made):
    with pytest.raises(EngineError, match="Guerreiro, Ladino"):
        sheet(made, classe="Mago")


def test_text_has_its_own_limit_or_the_ceiling_of_its_kind(made):
    assert sheet(made, curto="12345").state.characters["aria"].sheet["curto"] == "12345"
    with pytest.raises(EngineError, match="passa de 5"):
        sheet(made, curto="123456")
    assert sheet(made, alcunha="x" * 80)
    with pytest.raises(EngineError, match="passa de 80"):
        sheet(made, alcunha="x" * 81)
    assert sheet(made, historia="x" * 1000)
    with pytest.raises(EngineError, match="passa de 1000"):
        sheet(made, historia="x" * 1001)


def test_every_problem_is_reported_at_once(made):
    with pytest.raises(EngineError) as error:
        sheet(made, classe="Mago", curto="123456", fantasma="x")
    for part in ("Guerreiro", "passa de 5", "fantasma"):
        assert part in str(error.value)


def test_an_unknown_character_is_an_engine_error(made):
    campaign, state = made
    with pytest.raises(EngineError, match="'zed'"):
        edit_sheet(state, campaign, character_id="zed", values={}, allowed=ALLOWED)


# --- inventário --------------------------------------------------------------------------


def bag(made, rules, *items):
    _, state = made
    return edit_inventory(state, rules, character_id="aria", items=list(items))


def test_the_inventory_is_replaced_with_one_generic_event(made, rules):
    result = bag(made, rules, "corda", "tocha", "punhos")
    assert result.state.characters["aria"].inventory == ["corda", "tocha", "punhos"]
    event = result.state.events[-1]
    assert (event.kind, event.text) == ("character_edited", "Aria reorganizou o inventário.")
    assert event.data == {"character_id": "aria"}
    assert made[1].characters["aria"].inventory == ["corda", "punhos"]


def test_editing_never_logs_an_item_event_the_authors_rules_could_react_to(made, rules):
    kinds = [e.kind for e in bag(made, rules, "tocha").state.events]
    assert "item_gained" not in kinds
    assert "item_lost" not in kinds


def test_the_same_inventory_changes_nothing(made, rules):
    _, state = made
    assert bag(made, rules, "corda", "punhos").state is state


def test_the_player_cannot_give_themselves_a_weapon(made, rules):
    weapon = rules.weapons[1]  # o kit já deu `punhos`: outra arma é nova
    for spelled in (weapon.id, weapon.name, weapon.name.upper(), f" {weapon.id}".strip()):
        with pytest.raises(EngineError, match="arma"):
            bag(made, rules, "corda", "punhos", spelled)


def test_a_weapon_already_owned_can_stay_move_or_go_but_not_be_duplicated(made, rules):
    assert bag(made, rules, "punhos", "corda")  # só a ordem
    assert bag(made, rules, "corda").state.characters["aria"].inventory == ["corda"]  # largar
    with pytest.raises(EngineError, match="arma"):
        bag(made, rules, "corda", "punhos", "punhos")


def test_a_weapon_compared_without_accents_or_case_is_still_a_weapon(made, rules):
    system = rules.model_copy(
        update={
            "weapons": [rules.weapons[0].model_copy(update={"id": "arco", "name": "Arco Longo"})]
        }
    )
    _, state = made
    for spelled in ("ARCO", "arco longo", "Arco-Longo", "árco"):
        with pytest.raises(EngineError, match="arma"):
            edit_inventory(state, system, character_id="aria", items=["corda", "punhos", spelled])


@pytest.mark.parametrize("bad", ["", " tocha", "tocha ", "x" * 41])
def test_an_item_must_be_short_trimmed_text(made, rules, bad):
    with pytest.raises(EngineError, match="item"):
        bag(made, rules, bad)


def test_the_inventory_has_a_ceiling(made, rules):
    assert (
        len(bag(made, rules, *[f"i{n}" for n in range(30)]).state.characters["aria"].inventory)
        == 30
    )
    with pytest.raises(EngineError, match="30"):
        bag(made, rules, *[f"i{n}" for n in range(31)])


def test_an_item_of_exactly_the_maximum_length_or_one_character_is_valid(made, rules):
    result = bag(made, rules, "x" * 40, "y", "dois  espaços dentro")
    assert result.state.characters["aria"].inventory == ["x" * 40, "y", "dois  espaços dentro"]


def test_repeated_items_that_are_not_weapons_are_allowed(made, rules):
    result = bag(made, rules, "tocha", "tocha", "corda", "punhos")
    assert result.state.characters["aria"].inventory.count("tocha") == 2


def test_a_full_bag_still_refuses_a_new_weapon_and_reports_both_problems(made, rules):
    items = [f"i{n}" for n in range(30)] + [rules.weapons[-1].id]
    with pytest.raises(EngineError) as error:
        bag(made, rules, *items)
    assert "30" in str(error.value)
    assert "arma" in str(error.value)


def test_a_refused_inventory_edit_leaves_the_state_untouched(made, rules):
    _, state = made
    before = state.model_dump()
    with pytest.raises(EngineError):
        bag(made, rules, "")
    assert state.model_dump() == before


def test_the_inventory_of_an_unknown_character_is_an_engine_error(made, rules):
    _, state = made
    with pytest.raises(EngineError, match="'zed'"):
        edit_inventory(state, rules, character_id="zed", items=[])


def test_emptying_the_inventory_is_a_change(made, rules):
    result = bag(made, rules)
    assert result.state.characters["aria"].inventory == []
    assert result.state.events[-1].kind == "character_edited"


def test_editing_never_spends_the_rng(made, rules):
    _, state = made
    assert sheet(made, alcunha="Sombra").state.rng_draws == state.rng_draws
    assert bag(made, rules, "tocha").state.rng_draws == state.rng_draws


def test_no_values_or_no_allowed_field_changes_nothing(made):
    campaign, state = made
    assert sheet(made).state is state
    with pytest.raises(EngineError, match="não existe"):
        edit_sheet(state, campaign, character_id="aria", values={"classe": "Ladino"}, allowed=())


def test_clearing_a_choice_with_an_empty_value_is_allowed(made):
    campaign, _ = made
    first = sheet(made, classe="Ladino").state
    cleared = edit_sheet(
        first, campaign, character_id="aria", values={"classe": ""}, allowed=ALLOWED
    )
    assert cleared.state.characters["aria"].sheet == {}


def test_a_value_of_a_field_the_author_removed_is_kept_and_does_not_block_editing(made):
    campaign, state = made
    state = state.model_copy(deep=True)
    state.characters["aria"].sheet = {"sumiu": "valor antigo", "alcunha": "Velha"}
    result = edit_sheet(
        state, campaign, character_id="aria", values={"alcunha": "Nova"}, allowed=ALLOWED
    )
    assert result.state.characters["aria"].sheet == {"sumiu": "valor antigo", "alcunha": "Nova"}
    again = edit_sheet(
        state, campaign, character_id="aria", values={"alcunha": "Velha"}, allowed=ALLOWED
    )
    assert again.state is state


def test_a_refused_sheet_edit_changes_nothing_even_if_other_fields_are_valid(made):
    _, state = made
    before = state.model_dump()
    with pytest.raises(EngineError):
        sheet(made, alcunha="Sombra", classe="Mago")
    assert state.model_dump() == before


def test_keeping_and_dropping_an_item_fires_no_author_rule_while_gaining_one_does(
    campaign_data, rules
):
    hurt = {"effect": "damage", "target": "actor", "amount": "1"}
    campaign_data["rules"] = [
        {"id": "ganho", "name": "ganho", "on": {"event": "item_gained"}, "when": [], "do": [hurt]},
        {"id": "perda", "name": "perda", "on": {"event": "item_lost"}, "when": [], "do": [hurt]},
    ]
    campaign = Campaign.model_validate(campaign_data)
    state = initial_state(campaign, rules, 5)
    state = add_character(state, campaign, rules, character_id="aria", name="Aria").state
    since = len(state.events)

    def settled(new_state):
        return apply_rules(new_state, campaign, rules, since=since, budget=RuleBudget()).state

    hp = state.characters["aria"].hp
    gained = settled(give_item(state, character_id="aria", item="tocha").state)
    assert gained.characters["aria"].hp < hp  # o controle: a regra está viva
    lost = settled(take_item(gained, character_id="aria", item="tocha").state)
    assert lost.characters["aria"].hp < gained.characters["aria"].hp

    kept = edit_inventory(state, rules, character_id="aria", items=["tocha"]).state
    dropped = edit_inventory(kept, rules, character_id="aria", items=[]).state
    for edited in (kept, dropped):
        after = settled(edited)
        assert after.characters["aria"].hp == hp
        assert {e.kind for e in after.events[since:]} == {"character_edited"}


def test_a_short_text_field_refuses_a_line_break_but_a_note_keeps_it(made):
    with pytest.raises(EngineError, match="quebra de linha"):
        sheet(made, alcunha="Gato\nInventário: ouro")
    assert sheet(made, historia="Linha um\nLinha dois").state.characters["aria"].sheet == {
        "historia": "Linha um\nLinha dois"
    }


def test_an_item_with_a_trailing_line_break_is_refused_by_the_engine_itself(made, rules):
    _, state = made
    with pytest.raises(EngineError, match="inválido"):
        edit_inventory(state, rules, character_id="aria", items=["corda", "punhos", "tocha\n"])


@pytest.mark.parametrize("bad", ["tocha\n", "\ntocha", "tocha\n\n", "to\ncha"])
def test_an_item_with_a_line_break_is_refused_even_at_the_end(made, rules, bad):
    with pytest.raises(EngineError, match="item"):
        bag(made, rules, bad)


def test_a_short_text_field_takes_no_line_break_but_a_note_does(made):
    with pytest.raises(EngineError, match="quebra de linha"):
        sheet(made, alcunha="Som\nbra")
    assert sheet(made, historia="um\ndois").state.characters["aria"].sheet == {
        "historia": "um\ndois"
    }
