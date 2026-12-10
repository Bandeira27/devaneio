"""A biblioteca de personagens da conta: guardar uma cópia, editar, apagar e propor o encaixe numa mesa."""

import hashlib
import json
from dataclasses import replace
from itertools import count

import pytest

from conftest import make_storage, save_session
from devaneio.server import ApiFailure, Catalog, TableService
from devaneio.server import library as library_module
from devaneio.server.accounts import AccountService
from devaneio.server.auth import AccountPass
from devaneio.server.library import Library
from devaneio.server.models import (
    CommandRequest,
    CreateTableRequest,
    InventoryEdit,
    JoinRequest,
    LibraryEdit,
    LifecycleRequest,
    SheetEdit,
)
from devaneio.server.passwords import Passwords

FIELDS = [
    {"id": "classe", "name": "Classe", "kind": "choice", "options": ["Guerreiro", "Ladino"]},
    {"id": "alcunha", "name": "Alcunha", "kind": "text"},
    {"id": "tramas", "name": "Tramas", "kind": "text", "visible_to": "host"},
]
INVITE = "convite-fixo"


class Clock:
    now = 1_000_000.0

    def __call__(self):
        self.now += 1
        return self.now


@pytest.fixture
def world(tmp_path, campaign_data):
    folder = tmp_path / "campanhas"
    folder.mkdir()
    campaign_data["sheet"] = FIELDS
    (folder / "sombra-do-vale.json").write_text(json.dumps(campaign_data), encoding="utf-8")
    storage = make_storage(tmp_path / "mesas", max_tables=10)
    tokens = count(1)
    service = TableService(
        Catalog(folder),
        storage,
        token_source=lambda: f"token-{next(tokens)}",
        invite_source=lambda: INVITE,
    )
    accounts = AccountService(
        storage.database,
        passwords=Passwords(n=2**4, scrypt=hashlib.scrypt),
        clock=Clock(),
        token_source=lambda: f"sessao-{next(tokens)}",
        max_accounts=50,
    )
    return service, accounts, Library(service, Clock())


def person(accounts, handle):
    return accounts.signup(
        handle, handle.title(), "uma senha longa", origin="x", local=True
    ).account


def seated(service, account, name="Bia", *, table_id=None):
    """A conta com assento e personagem numa mesa (a mesa nova, se não for dada)."""
    if table_id is None:
        table_id = service.create_table(
            CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7)
        ).table_id
    token = service.join_table(table_id, JoinRequest(invite_code=INVITE, name=name)).token
    revision = service.get_table(table_id, token).revision
    service.run_command(
        table_id, token, CommandRequest(line=f'entrar {name.lower()} "{name}"', revision=revision)
    )
    service.claim_seat(table_id, token, account.id)
    return table_id, name.lower()


def failure(call, *args):
    with pytest.raises(ApiFailure) as caught:
        call(*args)
    return caught.value


@pytest.fixture
def bia(world):
    return person(world[1], "bia")


@pytest.fixture
def keep(world, bia):
    """Bia com o personagem `bia` guardado, com ficha e inventário."""
    service, _, library = world
    table_id, who = seated(service, bia)
    cred = AccountPass(bia.id)
    service.edit_sheet(table_id, cred, who, SheetEdit(values={"classe": "Ladino"}))
    service.edit_inventory(table_id, cred, who, InventoryEdit(items=["corda", "lanterna"]))
    return table_id, who, library.save(bia.id, table_id, who)


def test_saving_copies_what_the_player_chose(world, bia, keep):
    _, _, saved = keep
    assert (saved.name, saved.sheet, saved.inventory) == (
        "Bia",
        {"classe": "Ladino"},
        ["corda", "lanterna"],
    )
    assert saved.attributes
    assert saved.system_id
    assert saved.origin_title == "A Sombra do Vale"
    assert [c.id for c in world[2].of(bia.id)] == [saved.id]


def test_the_library_is_private_to_the_account(world, bia, keep):
    other = person(world[1], "caio")
    assert world[2].of(other.id) == []
    assert (
        failure(
            world[2].edit, other.id, keep[2].id, LibraryEdit(name="x", sheet={}, inventory=[])
        ).status
        == 404
    )
    assert failure(world[2].delete, other.id, keep[2].id).status == 404
    error = failure(world[2].fit, other.id, keep[2].id, keep[0])
    assert (error.status, error.code) == (404, "library_not_found")


def test_saving_needs_a_character_of_the_account_in_that_table(world, bia):
    service, _, library = world
    table_id, who = seated(service, bia)
    assert failure(library.save, bia.id, table_id, "ninguem").status == 404
    stranger = person(world[1], "caio")
    assert failure(library.save, stranger.id, table_id, who).status == 401


def test_the_library_has_a_ceiling(world, bia, monkeypatch):
    service, _, library = world
    table_id, who = seated(service, bia)
    monkeypatch.setattr(library_module, "MAX_CHARACTERS", 2)
    library.save(bia.id, table_id, who)
    library.save(bia.id, table_id, who)
    error = failure(library.save, bia.id, table_id, who)
    assert (error.status, error.code) == (409, "library_full")


def test_saving_again_makes_another_entry(world, bia, keep):
    again = world[2].save(bia.id, keep[0], keep[1])
    assert again.id != keep[2].id
    assert len(world[2].of(bia.id)) == 2


def test_editing_changes_only_the_copy(world, bia, keep):
    service, _, library = world
    table_id, who, saved = keep
    changed = library.edit(
        bia.id,
        saved.id,
        LibraryEdit(name="Bia, a Ladina", sheet={"alcunha": "Sombra"}, inventory=["mapa"]),
    )
    assert (changed.name, changed.sheet, changed.inventory) == (
        "Bia, a Ladina",
        {"alcunha": "Sombra"},
        ["mapa"],
    )
    assert changed.attributes == saved.attributes
    in_table = service.get_table(table_id, AccountPass(bia.id)).state.characters[who]
    assert in_table.name == "Bia"
    assert in_table.inventory[-2:] == ["corda", "lanterna"]
    assert changed.updated_at > saved.updated_at


def test_the_table_changing_later_does_not_change_the_copy(world, bia, keep):
    service, _, library = world
    table_id, who, saved = keep
    service.edit_inventory(table_id, AccountPass(bia.id), who, InventoryEdit(items=["outra"]))
    assert library.of(bia.id)[0].inventory == saved.inventory


def test_deleting_removes_only_the_copy(world, bia, keep):
    service, _, library = world
    library.delete(bia.id, keep[2].id)
    assert library.of(bia.id) == []
    assert who_still_there(service, bia, keep)


def who_still_there(service, bia, keep):
    return keep[1] in service.get_table(keep[0], AccountPass(bia.id)).state.characters


def test_fit_proposes_a_form_for_a_table_the_account_sits_at(world, bia, keep):
    service, _, library = world
    other_table, _ = seated(service, bia, "Bia2")
    fit = library.fit(bia.id, keep[2].id, other_table)
    assert (fit.name, fit.sheet, fit.inventory) == (
        "Bia",
        {"classe": "Ladino"},
        ["corda", "lanterna"],
    )
    assert fit.attributes == keep[2].attributes
    assert fit.left_out == []


def test_fit_needs_a_seat_in_the_table(world, bia, keep):
    service, _, library = world
    lonely = service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=3)
    ).table_id
    assert failure(library.fit, bia.id, keep[2].id, lonely).status == 401
    assert failure(library.fit, bia.id, keep[2].id, "nao-existe").status == 404


def test_saving_from_a_missing_table_is_404(world, bia):
    assert failure(world[2].save, bia.id, "nao-existe", "bia").status == 404


def test_fit_for_an_ended_table_is_refused(world, bia, keep):
    service, _, library = world
    created = service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=5)
    )
    seated(service, bia, "Bia2", table_id=created.table_id)
    revision = service.get_table(created.table_id, created.host_token).revision
    service.set_phase(
        created.table_id, created.host_token, LifecycleRequest(action="end", revision=revision)
    )
    error = failure(library.fit, bia.id, keep[2].id, created.table_id)
    assert (error.status, error.code) == (409, "table_ended")


def test_a_hidden_field_is_not_saved_for_a_player_but_is_for_the_host(world, bia, tmp_path):
    service, accounts, library = world
    ana = person(accounts, "ana")
    created = service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=2)
    )
    service.claim_seat(created.table_id, created.host_token, ana.id)
    table_id, who = seated(service, bia, table_id=created.table_id)
    session = service.load_session(table_id)
    character = session.state.characters[who]
    state = session.state.model_copy(
        update={
            "characters": {
                who: character.model_copy(update={"sheet": {"classe": "Ladino", "tramas": "x"}})
            }
        }
    )
    save_session(service, table_id, replace(session, state=state))
    assert library.save(bia.id, table_id, who).sheet == {"classe": "Ladino"}
