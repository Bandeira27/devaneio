"""As ações próprias na mesa: o que cada papel vê delas e o `usar` pela rota de comandos."""

import itertools
import json

import pytest

from conftest import CAMPAIGN_PATH, make_storage, open_for_play
from devaneio.server import ApiFailure, Catalog, TableService
from devaneio.server.models import CommandRequest, CreateTableRequest, JoinRequest

SPELL = {
    "id": "feitico",
    "name": "Lançar feitiço",
    "description": "Um golpe de magia.",
    "param": "npc",
    "steps": [{"effect": "damage", "target": "param", "amount": "2"}],
}
PUNISH = {
    "id": "punir",
    "name": "Punir o grupo",
    "role": "host",
    "steps": [{"effect": "damage", "target": "each_character", "amount": "1"}],
}
TOKENS = itertools.count()


@pytest.fixture
def desk(tmp_path):
    folder = tmp_path / "campanhas"
    folder.mkdir()
    data = json.loads(CAMPAIGN_PATH.read_text(encoding="utf-8"))
    data["actions"] = [SPELL, PUNISH]
    (folder / CAMPAIGN_PATH.name).write_text(json.dumps(data), encoding="utf-8")
    service = TableService(
        Catalog(folder),
        make_storage(tmp_path / "mesas", max_tables=10),
        token_source=lambda: f"token-{next(TOKENS)}",
        invite_source=lambda: "convite",
    )
    created = service.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7)
    )
    open_for_play(service, created.table_id)
    joined = service.join_table(created.table_id, JoinRequest(invite_code="convite", name="Bia"))
    return service, created.table_id, created.host_token, joined.token


def run(desk, token, line):
    service, table_id, _, _ = desk
    revision = service.get_table(table_id, token).revision
    return service.run_command(table_id, token, CommandRequest(line=line, revision=revision))


def test_each_role_sees_the_actions_it_can_use(desk):
    service, table_id, host, player = desk
    seen = lambda token: [  # noqa: E731 — helper de uma linha no teste
        (a.id, a.role) for a in service.get_table(table_id, token).actions
    ]
    assert seen(player) == [("feitico", "action")]
    assert seen(host) == [("feitico", "action"), ("punir", "host")]
    (info,) = service.get_table(table_id, player).actions
    assert (info.name, info.description, info.param) == (
        "Lançar feitiço",
        "Um golpe de magia.",
        "npc",
    )


def test_a_player_uses_a_player_action_and_the_host_one_stays_with_the_host(desk):
    _, _, host, player = desk
    run(desk, player, 'entrar bia "Bia"')
    result = run(desk, player, "usar feitico ferreiro")
    assert result.text.splitlines()[0] == "Bia usou Lançar feitiço em Bram."
    with pytest.raises(ApiFailure) as refused:
        run(desk, player, "usar punir")
    assert refused.value.status == 403
    assert run(desk, host, "usar punir").text.startswith("O anfitrião usou Punir o grupo.")


def test_the_group_sees_what_a_host_action_did_but_not_its_name(desk):
    service, table_id, host, player = desk
    run(desk, player, 'entrar bia "Bia"')
    since = service.get_table(table_id, player).revision
    run(desk, host, "usar punir")
    seen = service.get_events(table_id, player, since, wait=0).events
    assert [e.kind for e in seen] == ["damage"]
    assert "Punir" not in " ".join(e.text + e.prose for e in seen)
    kept = service.get_events(table_id, host, since, wait=0).events
    assert [e.kind for e in kept] == ["action_used", "damage"]
