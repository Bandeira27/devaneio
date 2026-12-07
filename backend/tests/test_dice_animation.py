"""A animação do dado é escolha do autor da campanha: ligada por padrão, e campanha antiga segue válida."""

import pytest
from pydantic import ValidationError

from devaneio.schema import Campaign

BASE = {"id": "c", "title": "C", "premise": "p", "start_location_id": "a"}


def test_animacao_do_dado_vem_ligada_em_campanha_antiga() -> None:
    assert Campaign.model_validate(BASE).dice_animation is True


def test_autor_pode_desligar_a_animacao() -> None:
    campaign = Campaign.model_validate({**BASE, "dice_animation": False})
    assert campaign.dice_animation is False


def test_animacao_do_dado_so_aceita_verdadeiro_ou_falso() -> None:
    with pytest.raises(ValidationError):
        Campaign.model_validate({**BASE, "dice_animation": "talvez"})
