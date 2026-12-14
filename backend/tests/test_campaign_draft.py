"""Rascunho de campanha a partir de uma ideia: o formato pedido, a limpeza da saída, a validação e o reparo."""

import json
from pathlib import Path

import pytest

from conftest import CAMPAIGN_PATH
from devaneio.game import DraftInvalidError, draft_campaign
from devaneio.llm import LlmError
from devaneio.llm.campaign_draft import (
    MAX_IDEA_CHARS,
    MAX_REPLY_CHARS,
    build_draft_messages,
    finish_draft,
    parse_draft,
)

CAMPAIGN_DIR = CAMPAIGN_PATH.parent

GOOD = {
    "title": "O Farol Apagado",
    "premise": "O farol de Ponta Cinza apagou numa noite sem vento e ninguém na vila sabe por quê.",
    "start_location_id": "cais",
    "locations": [
        {
            "id": "cais",
            "name": "Cais",
            "description": "Barcos amarrados e redes secando.",
            "connections": ["farol"],
        },
        {
            "id": "farol",
            "name": "Farol",
            "description": "Uma torre branca e fria.",
            "connections": ["cais"],
            "private_notes": ["A lente foi trocada por um espelho."],
        },
    ],
    "factions": [{"id": "contrabandistas", "name": "Contrabandistas", "goals": ["não ser vistos"]}],
    "npcs": [
        {
            "id": "guardiao",
            "name": "Tomás",
            "description": "O guardião do farol, assustado.",
            "location_id": "cais",
            "faction_id": "contrabandistas",
            "private_notes": ["Foi pago para apagar a luz."],
            "disposition": 0,
        }
    ],
    "beats": [
        {
            "id": "chegada",
            "title": "Chegar ao cais",
            "description": "O grupo chega à vila.",
            "complete_when": [{"kind": "at_location", "location_id": "cais"}],
        },
        {
            "id": "subida",
            "title": "Subir ao farol",
            "description": "A luz precisa voltar.",
            "requires": ["chegada"],
            "complete_when": [{"kind": "at_location", "location_id": "farol"}],
        },
    ],
    "facts": [
        {
            "id": "pago",
            "text": "Tomás foi pago para apagar o farol.",
            "about": "guardiao",
            "reveal_when": [{"kind": "at_location", "location_id": "farol"}],
        }
    ],
}


class Model:
    """Modelo falso: devolve as respostas na ordem e guarda o que recebeu."""

    description = "falso"

    def __init__(self, *replies):
        self.replies = list(replies)
        self.calls = []

    def complete(self, messages, *, json_mode=False, temperature=None):
        self.calls.append(
            {"messages": list(messages), "json_mode": json_mode, "temperature": temperature}
        )
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply if isinstance(reply, str) else json.dumps(reply)


def draft(model, idea="Um farol que apagou sozinho numa vila de pescadores."):
    return draft_campaign(model, idea, CAMPAIGN_DIR)


# --- o pedido ---------------------------------------------------------------------------


def test_the_request_carries_the_idea_and_asks_for_json_with_the_secret_rules():
    system, user = build_draft_messages("Uma ideia curta.")
    assert system["role"] == "system"
    assert user == {"role": "user", "content": "IDEIA DO MESTRE\nUma ideia curta."}
    for must in ("JSON", "private_notes", "reveal_when", "at_location", "beat_done"):
        assert must in system["content"]
    assert (
        "check_passed" not in system["content"]
    )  # depende de habilidades do sistema: fora do pedido


def test_a_long_idea_is_cut_at_the_limit():
    _, user = build_draft_messages("x" * (MAX_IDEA_CHARS + 500))
    assert len(user["content"]) <= MAX_IDEA_CHARS + len("IDEIA DO MESTRE\n")


# --- a saída ----------------------------------------------------------------------------


@pytest.mark.parametrize(
    "raw",
    [
        json.dumps(GOOD),
        "Aqui está a campanha:\n```json\n" + json.dumps(GOOD) + "\n```\nBoa sorte!",
        "<think>vou pensar</think>" + json.dumps(GOOD),
    ],
)
def test_the_parser_finds_the_json_object_even_with_fences_or_chatter(raw):
    assert parse_draft(raw)["title"] == "O Farol Apagado"


@pytest.mark.parametrize("raw", ["", "sem json aqui", "[1, 2, 3]", '{"title": '])
def test_a_reply_without_a_json_object_is_an_llm_error(raw):
    with pytest.raises(LlmError):
        parse_draft(raw)


def test_finishing_fills_the_fixed_parts_and_drops_what_the_model_may_not_write():
    parts = {
        **GOOD,
        "rules": [{"id": "x"}],
        "starting_kit": ["adaga"],
        "rules_id": "outro",
        "schema_version": 9,
        "narration_id": "../fora",
    }
    parts["npcs"] = [{**GOOD["npcs"][0], "weapon_id": "espada", "talk": {"mode": "free"}}]
    data = finish_draft(parts)
    assert data["schema_version"] == 1
    assert data["rules_id"] == "default"
    assert data["id"] == "o-farol-apagado"
    assert data["rules"] == []
    assert "narration_id" not in data
    assert "starting_kit" not in data
    assert set(data["npcs"][0]) <= {
        "id",
        "name",
        "description",
        "location_id",
        "faction_id",
        "private_notes",
        "disposition",
    }


def test_finishing_picks_the_first_location_when_the_start_is_missing():
    data = finish_draft({**GOOD, "start_location_id": "nao-existe"})
    assert data["start_location_id"] == "cais"


# --- o ciclo ----------------------------------------------------------------------------


def test_a_good_reply_becomes_a_valid_campaign_in_one_call():
    model = Model(GOOD)
    result = draft(model)
    assert (result.repaired, len(model.calls)) == (False, 1)
    assert model.calls[0]["json_mode"] is True
    assert model.calls[0]["temperature"] == 0.7
    assert result.data["id"] == "o-farol-apagado"
    assert result.report_errors == []


def test_an_invalid_reply_is_sent_back_once_with_the_problems_in_portuguese():
    broken = {**GOOD, "locations": [{**GOOD["locations"][0], "connections": ["porao"]}]}
    model = Model(broken, GOOD)
    result = draft(model)
    assert (result.repaired, len(model.calls)) == (True, 2)
    repair = model.calls[1]["messages"]
    assert repair[-2]["role"] == "assistant"
    assert "porao" in repair[-1]["content"]
    assert result.data["id"] == "o-farol-apagado"


def test_a_reply_that_is_not_json_is_also_repaired():
    model = Model("não sei fazer isso", GOOD)
    assert draft(model).repaired is True


def test_two_bad_replies_give_up_with_the_problems_of_the_last_one():
    broken = {**GOOD, "start_location_id": "cais", "locations": []}
    model = Model(broken, broken)
    with pytest.raises(DraftInvalidError) as failure:
        draft(model)
    assert len(model.calls) == 2
    assert failure.value.problems
    assert all(isinstance(p, str) and p for p in failure.value.problems)


def test_two_replies_without_json_give_up_too():
    with pytest.raises(DraftInvalidError):
        draft(Model("nada", "nada de novo"))


def test_a_server_failure_is_not_retried_and_propagates():
    model = Model(LlmError("fora do ar"))
    with pytest.raises(LlmError):
        draft(model)
    assert len(model.calls) == 1


def test_the_idea_is_not_validated_here_but_never_empty(tmp_path: Path):
    with pytest.raises(ValueError, match="ideia"):
        draft_campaign(Model(GOOD), "   ", CAMPAIGN_DIR)


@pytest.mark.parametrize(
    ("parts", "repaired"),
    [
        ({**GOOD, "locations": [{"id": ["x"], "name": "A"}]}, True),
        ({**GOOD, "start_location_id": ["cais"]}, False),  # cai no primeiro local: vale
        ({**GOOD, "locations": ["texto", 3, None]}, True),
        ({**GOOD, "title": ["não é texto"], "premise": 7}, True),  # sem título nem premissa
    ],
)
def test_odd_types_in_the_model_output_never_crash_the_draft(parts, repaired):
    assert isinstance(finish_draft(parts)["start_location_id"], str)
    assert draft(Model(parts, GOOD)).repaired is repaired


def test_the_repair_resends_only_a_capped_copy_of_a_huge_reply():
    huge = "x" * 200_000
    model = Model(huge, GOOD)
    draft(model)
    assert len(model.calls[1]["messages"][-2]["content"]) <= MAX_REPLY_CHARS
