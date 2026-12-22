"""Uma recusa não distingue o que está escondido do que não existe: mesmo status, mesmo código, mesmo texto."""

import itertools
import json

import pytest

from conftest import CAMPAIGN_PATH, make_storage, open_for_play
from devaneio.server import ApiFailure, Catalog, TableService
from devaneio.server.models import CommandRequest, CreateTableRequest, JoinRequest

HIDDEN, MISSING = "sacerdote", "ninguem"  # o sacerdote está nas ruínas; o grupo, na vila
CLOSED, UNKNOWN = "trato", "nada"
TOPICS = [
    {"id": "oficio", "label": "O ofício", "text": "Forjo.", "once": False},
    {
        "id": CLOSED,
        "label": "Um trato",
        "text": "Fechado.",
        "costs_action": True,
        "when": [{"kind": "at_location", "location_id": "ruinas"}],
    },
]
BLESS = {
    "id": "benzer",
    "name": "Benzer",
    "param": "character",
    "steps": [{"effect": "heal", "target": "param", "amount": "1"}],
}
TOKENS = itertools.count()


class Desk:
    def __init__(self, folder, disposition=0):
        data = json.loads(CAMPAIGN_PATH.read_text(encoding="utf-8"))
        data["actions"], data["rules"] = [BLESS], []  # as regras do exemplo citam os assuntos dele
        smith = next(n for n in data["npcs"] if n["id"] == "ferreiro")
        smith |= {"talk": {"mode": "lines", "topics": TOPICS}, "disposition": disposition}
        catalog = folder / "campanhas"
        catalog.mkdir()
        (catalog / CAMPAIGN_PATH.name).write_text(json.dumps(data), encoding="utf-8")
        self.service = TableService(
            Catalog(catalog),
            make_storage(folder / "mesas", max_tables=2),
            token_source=lambda: f"token-{next(TOKENS)}",
            invite_source=lambda: "convite",
        )
        created = self.service.create_table(
            CreateTableRequest(campaign_id="sombra-do-vale", host_name="Ana", seed=7)
        )
        self.id = created.table_id
        self.bia = self.join("Bia")
        self.caio = self.join("Caio")  # segura o turno aberto depois de Bia agir

    def join(self, name):
        request = JoinRequest(invite_code="convite", name=name)
        return self.service.join_table(self.id, request).token

    def play(self):
        open_for_play(self.service, self.id)
        self.cmd(self.bia, 'entrar bia "Bia"')
        self.cmd(self.caio, 'entrar caio "Caio"')
        return self

    def cmd(self, token, line, stale=False):
        revision = self.service.get_table(self.id, token).revision + (100 if stale else 0)
        request = CommandRequest(line=line, revision=revision)
        return self.service.run_command(self.id, token, request)

    def refusal(self, line, word, **kwargs):
        """A recusa de ``line`` com ``word`` no lugar de ``{}``, sem a própria palavra."""
        with pytest.raises(ApiFailure) as info:
            self.cmd(self.bia, line.format(word), **kwargs)
        error = info.value
        return error.status, error.code, error.message.replace(word, "<id>")


@pytest.fixture
def desk(tmp_path):
    return Desk(tmp_path)


AIMED = [
    "atacar punhos {}",
    "atacar inexistente {}",
    "testar lutar normal {}",
    "testar lutar normal vantagem {}",
    "testar inexistente normal {}",
    "usar benzer {}",
    "falar {}",
    "falar {} oficio",
]


@pytest.mark.parametrize("line", AIMED)
def test_a_hidden_npc_is_refused_like_one_that_does_not_exist(desk, line):
    desk.play()
    assert desk.refusal(line, HIDDEN) == desk.refusal(line, MISSING)


@pytest.mark.parametrize("line", AIMED)
def test_the_moment_of_the_table_is_checked_before_the_target(desk, line):
    desk.play()
    hidden = desk.refusal(line, HIDDEN, stale=True)
    assert hidden == desk.refusal(line, MISSING, stale=True)
    assert hidden[1] == "stale_revision"


@pytest.mark.parametrize("line", AIMED)
def test_a_target_says_nothing_in_the_waiting_room(desk, line):
    desk.cmd(desk.bia, 'entrar bia "Bia"')
    assert desk.refusal(line, HIDDEN) == desk.refusal(line, MISSING)


@pytest.mark.parametrize("line", AIMED)
def test_a_target_says_nothing_after_the_action_is_spent(desk, line):
    desk.play().cmd(desk.bia, "testar lutar normal")
    assert desk.refusal(line, HIDDEN) == desk.refusal(line, MISSING)


def test_a_stale_join_does_not_tell_whether_the_id_is_taken(desk):
    hidden = desk.refusal('entrar {} "Bia"', HIDDEN, stale=True)
    assert hidden == desk.refusal('entrar {} "Bia"', MISSING, stale=True)
    assert hidden[1] == "stale_revision"


def test_a_taken_id_does_not_say_whose_it_is(desk):
    desk.cmd(desk.caio, 'entrar caio "Caio"')
    assert desk.refusal('entrar {} "Bia"', HIDDEN) == desk.refusal('entrar {} "Bia"', "caio")


@pytest.mark.parametrize("disposition", [0, -5], ids=["amistoso", "hostil"])
@pytest.mark.parametrize("acted", [False, True], ids=["antes-de-agir", "depois-de-agir"])
def test_a_closed_topic_is_refused_like_one_that_does_not_exist(tmp_path, disposition, acted):
    desk = Desk(tmp_path, disposition).play()
    if acted:
        desk.cmd(desk.bia, "testar lutar normal")
    assert desk.refusal("falar ferreiro {}", CLOSED) == desk.refusal("falar ferreiro {}", UNKNOWN)
