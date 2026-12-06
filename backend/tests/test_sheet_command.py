"""O comando `ficha` do CLI mostra os campos da ficha que o autor definiu."""

from dataclasses import replace

import pytest

from conftest import CAMPAIGN_PATH
from devaneio.game import TableMeta, execute, new_game
from devaneio.schema import Campaign

FIELDS = [
    {"id": "classe", "name": "Classe", "kind": "choice", "options": ["Guerreiro", "Ladino"]},
    {"id": "historia", "name": "História", "kind": "note"},
    {"id": "segredo", "name": "Segredo", "kind": "text", "visible_to": "owner"},
    {"id": "tramas", "name": "Tramas", "kind": "text", "visible_to": "host"},
    {"id": "vazio", "name": "Vazio", "kind": "text"},
]
VALUES = {
    "classe": "Ladino",
    "historia": "Nasci no cais.",
    "segredo": "Devo ao Conde.",
    "tramas": "Cobra do Conde.",
    "sumiu": "campo que o autor tirou",
}


@pytest.fixture
def session(tmp_path):
    base = new_game(CAMPAIGN_PATH, tmp_path / "partida.json", seed=7)
    data = base.campaign.model_dump(mode="json") | {"sheet": FIELDS}
    session, _ = execute(
        replace(base, campaign=Campaign.model_validate(data)), 'entrar aria "Aria"'
    )
    state = session.state.model_copy(deep=True)
    state.characters["aria"].sheet = VALUES
    return replace(session, state=state)


def test_the_cli_shows_every_filled_field_in_the_authors_order(session):
    _, text = execute(session, "ficha")
    assert text.endswith(
        "Classe: Ladino\nHistória: Nasci no cais.\nSegredo: Devo ao Conde.\nTramas: Cobra do Conde."
    )
    assert "Vazio" not in text  # campo sem valor não ocupa linha
    assert "campo que o autor tirou" not in text  # valor órfão fica de fora


def test_on_a_table_the_text_has_no_role_filter_so_only_what_everyone_sees_shows(session):
    table = TableMeta(invite_hash="x")
    _, text = execute(replace(session, table=table), "ficha")
    assert "Classe: Ladino" in text
    assert "Nasci no cais." in text
    assert "Devo ao Conde." not in text
    assert "Cobra do Conde." not in text


def test_without_fields_the_sheet_is_as_before(tmp_path):
    base = new_game(CAMPAIGN_PATH, tmp_path / "partida.json", seed=7)
    session, _ = execute(base, 'entrar aria "Aria"')
    _, text = execute(session, "ficha")
    assert text.splitlines()[-1].startswith("Inventário:")


def test_a_sheet_asked_by_id_shows_that_characters_fields(session):
    _, text = execute(session, "ficha aria")
    assert "Classe: Ladino" in text


def test_the_fields_come_after_the_inventory_and_keep_their_line_breaks(session):
    state = session.state.model_copy(deep=True)
    state.characters["aria"].sheet = {"historia": "Linha um\nLinha dois"}
    _, text = execute(replace(session, state=state), "ficha")
    assert text.endswith("\nHistória: Linha um\nLinha dois")
    assert text.index("Inventário:") < text.index("História:")


def test_a_field_with_an_empty_value_is_left_out(session):
    state = session.state.model_copy(deep=True)
    state.characters["aria"].sheet = {"classe": ""}
    _, text = execute(replace(session, state=state), "ficha")
    assert "Classe" not in text
