import pytest

from devaneio.engine import add_character, initial_state
from devaneio.llm import LlmError, narrate_with_llm
from devaneio.llm.narration import MAX_CHARS, NARRATOR_SYSTEM, clean_narration
from fakes import ScriptedClient


@pytest.fixture
def state(campaign, rules):
    return add_character(
        initial_state(campaign, rules, 1), campaign, rules, character_id="aria", name="Aria"
    ).state


def test_narrates_a_batch_of_events(campaign, state):
    client = ScriptedClient("  Aria avança\n pela trilha,  e a névoa a engole.  ")
    out = narrate_with_llm(
        client, campaign, state, ["Aria testa Furtividade: sucesso", "O grupo vai para a floresta."]
    )
    assert out == "Aria avança pela trilha, e a névoa a engole."
    call = client.calls[0]
    assert call["json_mode"] is False
    assert call["temperature"] == 0.8
    system, user = call["messages"]
    assert system["content"] == NARRATOR_SYSTEM
    assert "Não mude nenhum fato" in system["content"]
    assert "Campanha: A Sombra do Vale" in user["content"]
    assert "Local: Vila de Pedra Alta." in user["content"]
    assert "Grupo: Aria" in user["content"]
    assert "- Aria testa Furtividade: sucesso\n- O grupo vai para a floresta." in user["content"]


def test_system_prompt_keeps_notes_and_attributes_out_of_the_prose():
    # Modelos pequenos narravam "Marco concluído" como fato do mundo e liam FOR/AGI como personalidade.
    assert 'começam com "Marco" ou "Diretor"' in NARRATOR_SYSTEM
    # Visto no log de uma mesa: o parágrafo citava "tensão do diretor em 0,28" e o fim do turno.
    assert "Fim do turno" in NARRATOR_SYSTEM
    assert "Não cite valores de atributos" in NARRATOR_SYSTEM
    assert "traço de personalidade" in NARRATOR_SYSTEM


@pytest.mark.parametrize(
    ("raw", "fragment"),
    [
        ("", "vazia"),
        ("   \n ", "vazia"),
        ('{"narracao": "x"}', "formato de dados"),
        ("```\ntexto\n```", "formato de dados"),
        ("x" * (MAX_CHARS + 1), "longa demais"),
    ],
)
def test_bad_outputs_are_rejected(campaign, state, raw, fragment):
    with pytest.raises(LlmError, match=fragment):
        narrate_with_llm(ScriptedClient(raw), campaign, state, ["evento"])


def test_client_errors_propagate(campaign, state):
    with pytest.raises(LlmError, match="rede caiu"):
        narrate_with_llm(ScriptedClient(LlmError("rede caiu")), campaign, state, ["evento"])


def test_limit_is_inclusive():
    assert clean_narration("x" * MAX_CHARS) == "x" * MAX_CHARS


def test_control_and_invisible_characters_are_removed_from_the_prose():
    raw = "Linha\n" + chr(0x1B) + "[2J com " + chr(0x202E) + "bidi" + chr(0x200B) + " e   espaços."
    assert clean_narration(raw) == "Linha [2J com bidi e espaços."
    with pytest.raises(LlmError, match="vazia"):
        clean_narration(chr(0x1B) + chr(0x200B) + "  ")


def test_line_breaks_between_words_stay_word_breaks():
    assert clean_narration("um\ndois\ttrês\u2028quatro") == "um dois três quatro"
