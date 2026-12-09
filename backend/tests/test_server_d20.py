"""O d20 que a mesa encena: só a face de um teste de um dado de vinte lados, nunca total nem margem."""

import pytest
from pydantic import ValidationError

from devaneio.schema import Event
from devaneio.server.models import EventView, RulesView
from devaneio.server.turns import d6_of, d20_of


def check(rolls):
    return Event(turn=1, kind="check", text="x", data={"rolls": rolls, "total": 99, "margin": 7})


def test_um_teste_de_um_d20_mostra_a_face():
    assert d20_of(check([{"dice": "1d20", "values": [13]}])) == 13


@pytest.mark.parametrize(
    "rolls",
    [
        [],
        [{"dice": "2d6", "values": [3, 4]}],
        [{"dice": "2d20", "values": [3, 4]}],
        [{"dice": "1d20", "values": [3]}, {"dice": "1d6", "values": [2]}],
        "lixo",
        [{"dice": "1d20", "values": ["x"]}],
        [{"dice": "1d20", "values": [0]}],
        [{"dice": "1d20", "values": [21]}],
    ],
)
def test_sem_um_unico_d20_valido_nao_ha_face(rolls):
    assert d20_of(check(rolls)) is None


def test_so_o_teste_tem_face():
    event = Event(
        turn=1, kind="damage", text="x", data={"rolls": [{"dice": "1d20", "values": [5]}]}
    )
    assert d20_of(event) is None
    assert d20_of(Event(turn=1, kind="check", text="x", data={})) is None


def test_a_visao_do_evento_leva_a_face_e_o_padrao_e_sem_ela():
    base = {"index": 0, "turn": 1, "kind": "check", "text": "t", "prose": "p"}
    assert EventView(**base).d20 is None
    assert EventView(**base, d20=13).d20 == 13


def test_a_visao_das_regras_diz_se_o_autor_quer_a_animacao(rules):
    assert RulesView.of(rules, []).dice_animation is True
    assert RulesView.of(rules, [], dice_animation=False).dice_animation is False


def test_um_teste_de_2d6_mostra_as_duas_faces():
    assert d6_of(check([{"dice": "2d6", "values": [5, 3]}])) == [5, 3]


@pytest.mark.parametrize(
    "rolls",
    [
        [],
        [{"dice": "1d20", "values": [13]}],
        [{"dice": "3d6", "values": [1, 2, 3]}],
        [{"dice": "2d6", "values": [3]}],
        [{"dice": "2d6", "values": [0, 3]}],
        [{"dice": "2d6", "values": [3, 7]}],
        [{"dice": "2d6", "values": [True, 3]}],
        [{"dice": "2d6", "values": ["x", 3]}],
        [{"dice": "2d6", "values": [3, 4]}, {"dice": "1d6", "values": [2]}],
        "lixo",
    ],
)
def test_sem_um_unico_2d6_valido_nao_ha_faces(rolls):
    assert d6_of(check(rolls)) is None


def test_so_o_teste_tem_faces_de_2d6():
    event = Event(
        turn=1, kind="damage", text="x", data={"rolls": [{"dice": "2d6", "values": [5, 3]}]}
    )
    assert d6_of(event) is None
    assert d6_of(Event(turn=1, kind="check", text="x", data={})) is None


def test_a_visao_do_evento_leva_as_faces_dos_dois_d6_e_o_padrao_e_sem_elas():
    base = {"index": 0, "turn": 1, "kind": "check", "text": "t", "prose": "p"}
    assert EventView(**base).d6 is None
    assert EventView(**base, d6=[5, 3]).d6 == [5, 3]
    for ruim in ([5], [5, 3, 1], [0, 3], [3, 7]):
        with pytest.raises(ValidationError):
            EventView(**base, d6=ruim)
