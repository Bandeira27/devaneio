"""LLM no papel de narrador: transforma os eventos mecânicos de uma ação em prosa.

Só exibição: o texto nunca volta para o estado, então prosa errada não corrompe a partida.
A saída é validada de forma grosseira (não vazia, curta, não-JSON); quem chama cai na
gramática se der erro.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Sequence

from devaneio.schema import Campaign, GameState, Recap

from .client import ChatClient
from .errors import LlmError
from .memory import fit_recap
from .text import clean_text

MAX_CHARS = 900
# Fim de frase seguido de espaço: só o que já terminou é entregue em streaming.
SENTENCE_END = re.compile(r"""[.!?…]["'\u201d\u2019»)\]]*\s""")
# Teto da memória no prompt do narrador (uns 150 tokens): ele só precisa de continuidade.
MAX_NARRATION_MEMORY_CHARS = 600
NARRATOR_SYSTEM = """\
Você narra um RPG de mesa em português do Brasil. Receberá os eventos mecânicos que acabaram
de acontecer. Escreva UM parágrafo curto (2 a 4 frases) em prosa.

Regras:
- Não mude nenhum fato, resultado ou número dos eventos; não invente acontecimentos além deles.
- Não revele segredos nem informações que os eventos não mostram.
- Linhas que começam com "Marco" ou "Diretor", e as de fim de turno ("Fim do turno"), são anotações
  do sistema: não as narre nem as cite (nada de tensão, ações do diretor ou número do turno).
- Não cite valores de atributos (FOR, AGI, MEN, PRE) nem pontos de vida na prosa, a não ser como
  resultado de um teste ou golpe; nunca os interprete como traço de personalidade.
- "Grupo agora" e "Antes" são só contexto para manter a continuidade: não os narre nem os repita;
  narre apenas os eventos.
- Sem listas, sem JSON, sem markdown, sem títulos.
"""


def memory_block(recap: Recap | None) -> str:
    """O "Grupo agora" e o "Antes" do prompt, em até ``MAX_NARRATION_MEMORY_CHARS``; vazio sem memória.

    "Antes" junta as partes que não são o presente, na ordem de prioridade do corte.
    """
    fitted = fit_recap(recap, MAX_NARRATION_MEMORY_CHARS) if recap is not None else {}
    now = fitted.pop("agora", [])
    before = [line for lines in fitted.values() for line in lines]
    blocks = [
        f"{title}:\n" + "\n".join(f"- {line}" for line in lines)
        for title, lines in (("Grupo agora", now), ("Antes", before))
        if lines
    ]
    return "".join(f"{block}\n\n" for block in blocks)


def build_narration_messages(
    campaign: Campaign,
    state: GameState,
    event_texts: Sequence[str],
    recap: Recap | None = None,
) -> list[dict[str, str]]:
    """As mensagens que pedem um parágrafo de prosa para os eventos novos.

    ``recap``: a memória da partida sem os eventos que estão sendo narrados (quem chama os
    esconde), para não contar a mesma coisa duas vezes.
    """
    here = next((loc for loc in campaign.locations if loc.id == state.current_location_id), None)
    place = f"{here.name}. {here.description}" if here else state.current_location_id
    party = ", ".join(c.name for c in state.characters.values()) or "ninguém"
    events = "\n".join(f"- {t}" for t in event_texts)
    return [
        {"role": "system", "content": NARRATOR_SYSTEM},
        {
            "role": "user",
            "content": (
                f"Campanha: {campaign.title}\nLocal: {place}\nGrupo: {party}\n\n"
                f"{memory_block(recap)}Eventos:\n{events}"
            ),
        },
    ]


def _check_prose(text: str) -> None:
    if text.startswith(("{", "[", "```")):
        raise LlmError("a narração veio em formato de dados, não em prosa")
    if len(text) > MAX_CHARS:
        raise LlmError(f"narração longa demais ({len(text)} caracteres)")


def clean_narration(raw: str) -> str:
    """Limpa a prosa devolvida pelo LLM; `LlmError` se veio vazia."""
    text = clean_text(raw)
    if not text:
        raise LlmError("narração vazia")
    _check_prose(text)
    return text


class _Sentences:
    """Junta o que chega em streaming e entrega frase por frase, já limpa e conferida."""

    def __init__(self, on_piece: Callable[[str], None]) -> None:
        self._on_piece = on_piece
        self._raw = ""
        self._sent = 0  # até onde de ``_raw`` já foi entregue

    def feed(self, delta: str) -> None:
        self._raw += delta
        _check_prose(clean_text(self._raw))
        while end := SENTENCE_END.search(self._raw, self._sent):
            self._emit(end.end())

    def finish(self) -> None:
        self._emit(len(self._raw))

    def _emit(self, until: int) -> None:
        piece = clean_text(self._raw[self._sent : until])
        self._sent = until
        if piece:
            self._on_piece(piece)


def narrate_with_llm(
    client: ChatClient,
    campaign: Campaign,
    state: GameState,
    event_texts: Sequence[str],
    recap: Recap | None = None,
    *,
    on_piece: Callable[[str], None] | None = None,
) -> str:
    """Um parágrafo para o lote de eventos. ``LlmError`` em qualquer falha.

    Com ``on_piece``, pede streaming e entrega cada frase assim que ela termina; juntas com um
    espaço, são o texto devolvido. Um ``LlmError`` pode vir depois de frases já entregues.
    """
    messages = build_narration_messages(campaign, state, event_texts, recap)
    if on_piece is None:
        return clean_narration(client.complete(messages, temperature=0.8))
    sentences = _Sentences(on_piece)
    raw = client.stream(messages, on_text=sentences.feed, temperature=0.8)
    text = clean_narration(raw)
    sentences.finish()
    return text
