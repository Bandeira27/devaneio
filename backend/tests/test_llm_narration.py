import pytest

from devaneio.engine import add_character, initial_state
from devaneio.llm import LlmError, narrate_with_llm
from devaneio.llm.narration import (
    MAX_CHARS,
    MAX_NARRATION_MEMORY_CHARS,
    NARRATOR_SYSTEM,
    build_narration_messages,
    clean_narration,
)
from devaneio.schema import Recap, RecapLine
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


def test_the_narrator_reads_the_group_now_and_what_came_before(campaign, state):
    recap = Recap(
        now=[RecapLine(turn=3, text="Grupo: Aria (hp 4/10)")],
        here=[RecapLine(turn=1, text="Aria atacou Bram: falha")],
        before=[RecapLine(turn=0, text="O grupo vai de Vila para Floresta.")],
    )
    user = build_narration_messages(campaign, state, ["Aria respira"], recap)[1]["content"]
    assert "Grupo agora:\n- Grupo: Aria (hp 4/10)" in user
    assert "Antes:\n- turno 1: Aria atacou Bram: falha\n- turno 0: O grupo vai de Vila" in user
    assert user.index("Grupo agora") < user.index("Antes") < user.index("Eventos:")


def test_without_a_memory_the_narration_prompt_is_as_before(campaign, state):
    user = build_narration_messages(campaign, state, ["Aria respira"])[1]["content"]
    assert "Grupo agora" not in user
    assert "Antes:" not in user


def test_the_memory_is_cut_to_the_limit_of_the_narrator(campaign, state):
    recap = Recap(here=[RecapLine(turn=i, text="y" * 100) for i in range(20)])
    user = build_narration_messages(campaign, state, ["Aria respira"], recap)[1]["content"]
    block = user.split("Antes:\n")[1].split("\n\nEventos:")[0]
    assert sum(len(line) - 2 for line in block.splitlines()) <= MAX_NARRATION_MEMORY_CHARS
    assert "(mais " in block


def test_narrate_with_llm_sends_the_memory(campaign, state):
    client = ScriptedClient("Aria respira fundo.")
    recap = Recap(here=[RecapLine(turn=1, text="Aria atacou Bram: falha")])
    narrate_with_llm(client, campaign, state, ["Aria respira"], recap)
    assert "Aria atacou Bram: falha" in client.calls[0]["messages"][1]["content"]


# --- streaming ----------------------------------------------------------------


def narrate_in_pieces(campaign, state, *reply):
    pieces: list[str] = []
    text = narrate_with_llm(
        ScriptedClient(list(reply)), campaign, state, ["Ana ataca."], on_piece=pieces.append
    )
    return text, pieces


def test_pieces_are_whole_sentences_that_add_up_to_the_narration(campaign, state):
    text, pieces = narrate_in_pieces(
        campaign, state, "A névoa so", "be. O lobo\n", "recua! E agora"
    )
    assert pieces == ["A névoa sobe.", "O lobo recua!", "E agora"]
    assert " ".join(pieces) == text


def test_data_instead_of_prose_is_never_delivered(campaign, state):
    pieces: list[str] = []
    client = ScriptedClient(['{"a": "b. ', 'c"}'])
    with pytest.raises(LlmError, match="formato de dados"):
        narrate_with_llm(client, campaign, state, ["x"], on_piece=pieces.append)
    assert pieces == []


def test_a_narration_that_grows_too_long_stops_being_delivered(campaign, state):
    pieces: list[str] = []
    client = ScriptedClient(["Curta. ", "x" * 900 + ". ", "Depois. "])
    with pytest.raises(LlmError, match="longa demais"):
        narrate_with_llm(client, campaign, state, ["x"], on_piece=pieces.append)
    assert pieces == ["Curta."]


def test_control_characters_are_removed_from_pieces(campaign, state):
    _, pieces = narrate_in_pieces(campaign, state, "Um \x1b[31mlobo\u202e. ", "Fim.")
    assert pieces == ["Um [31mlobo.", "Fim."]
