"""Saída da API: criação da mesa, eventos, falas e resultados de comando."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import Field

from devaneio.engine import GameStatus
from devaneio.game import Role
from devaneio.schema import (
    Id,
    StrictModel,
)

from .state import TableView


class TableCreated(StrictModel):
    """A mesa recém-criada: o id, o token do anfitrião (que só aparece aqui) e o convite."""

    table_id: Id
    host_token: str
    invite_code: str
    table: TableView


Outcome = Literal[
    "critical_failure",
    "failure",
    "success",
    "critical_success",
    "critical_miss",
    "miss",
    "hit",
    "critical_hit",
    "damage",
    "incapacitated",
    "heal",
]


class FallenView(StrictModel):
    """Quem caiu num evento de dano, para a mesa encenar a queda.

    ``kind`` diz se é personagem (cai a 0 de vida, dá para curar) ou NPC (cai de vez). ``skull`` é a marca de morte
    do autor, só em NPC: pede a cena da caveira. Em personagem é sempre ``False``.
    """

    kind: Literal["character", "npc"]
    id: Id
    skull: bool


class EventView(StrictModel):
    """Um evento do log como o cliente o recebe.

    Sem ``data``. ``prose`` é sempre a narração da gramática do próprio evento. ``narration`` é
    o parágrafo do LLM para o lote de uma ação de texto livre, só no primeiro evento visível do
    lote (nos outros é ``None``). Os dois são exibição, nunca voltam ao estado, e são iguais para
    todos os jogadores.

    ``outcome`` é só o desfecho para o selo do feed: o grau de um teste (``success``...), de um
    ataque (``hit``...), ``damage``/``incapacitated`` num dano e ``heal`` numa cura. ``None`` nos
    demais eventos. ``d20`` é só a face de um teste de um único d20, para a mesa encenar a rolagem (o
    ``text`` já a mostra a quem vê o evento). ``d6`` é o par de faces de um teste de ``2d6``, pelo mesmo motivo. Os campos
    nunca levam total nem margem (``data`` não sai). ``fallen`` só vem num dano que derrubou o alvo: quem caiu e se o
    NPC tem a marca da caveira; ``None`` nos demais eventos.
    """

    index: int
    turn: int
    kind: str
    text: str
    prose: str
    narration: str | None = None
    outcome: Outcome | None = None
    d20: int | None = Field(default=None, ge=1, le=20)
    d6: list[Annotated[int, Field(ge=1, le=6)]] | None = Field(
        default=None, min_length=2, max_length=2
    )
    fallen: FallenView | None = None


class TalkView(StrictModel):
    """Uma fala do mestre ou de um NPC.

    Vem de uma ação de texto livre e é igual para todos. ``after`` é a revisão da mesa na hora (o cliente a encaixa entre os eventos) e ``to`` é o
    personagem que a provocou. Não é evento: o LLM nunca escreve no estado.
    """

    seq: int
    after: int
    to: Id
    text: str


class ChatMessageView(StrictModel):
    """Uma mensagem do chat da mesa: para todos, ou um sussurro que só quem enviou e quem recebe veem. Texto puro: o servidor não escapa marcação."""

    seq: int
    player_id: Id
    name: str
    role: Role
    text: str
    # Sussurro: o jogador que o recebe e o nome dele agora; os dois nulos = mensagem para a mesa toda.
    to: Id | None = None
    to_name: str | None = None
    at: float  # quando foi enviada, em segundos de época do servidor


class ChatView(StrictModel):
    """Mensagens do chat desde a posição pedida, com a última posição para a próxima leitura."""

    messages: list[ChatMessageView]
    chat_seq: int


class DraftView(StrictModel):
    """A narração que o mestre ainda está escrevendo, antes de virar ``narration`` de um evento.

    ``pieces`` são as frases prontas, na ordem. ``interrupted``: o que chegou não vale (o mestre falhou ou
    a mesa mudou no meio) e ``after`` é a revisão em que ficou o resumo que vale no lugar.
    """

    pieces: list[str]
    interrupted: bool = False
    after: int = 0


class EventsView(StrictModel):
    """Eventos e falas novos desde a última leitura, com as posições para a próxima."""

    revision: int
    events: list[EventView]
    # `talk_seq` é a última fala; o cliente a devolve em `since_talk`. Sobe entre reinícios.
    talk: list[TalkView] = Field(default_factory=list)
    talk_seq: int = 0
    # `chat_seq` é a última mensagem do chat; o cliente a devolve em `since_chat`.
    chat: list[ChatMessageView] = Field(default_factory=list)
    chat_seq: int = 0
    # O jogador cujo texto livre o mestre de IA está lendo agora (``None`` se ninguém); o cliente o devolve em
    # `since_speaking`. Só uma chamada de texto livre roda por mesa, então é no máximo um.
    speaking: Id | None = None
    # `draft_seq` muda a cada mudança do rascunho; o cliente o devolve em `since_draft`.
    draft: DraftView | None = None
    draft_seq: int = 0


class CommandResult(StrictModel):
    """O resultado de um comando: o que ele produziu e como a mesa ficou."""

    revision: int
    events: list[EventView]  # os que este comando (e o fim de turno automático) produziu
    text: str
    status: GameStatus
    turn_ended: bool


class SayResult(CommandResult):
    """O resultado de um texto livre: o de um comando, mais a fala do mestre."""

    say: str  # fala do mestre/NPC: só exibida e só para quem enviou o texto
    commands: list[str]  # as ações que o LLM propôs e o motor aplicou


class TalkResult(CommandResult):
    """O resultado de uma fala a um NPC: o de um comando, mais o tópico tocado e a resposta do NPC."""

    topic_id: str  # vazio quando foi conversa sem tópico
    reply: str


class CopilotAnswer(StrictModel):
    """A resposta do copiloto, só para o anfitrião."""

    text: str  # só para o anfitrião que perguntou: nunca vai ao mural nem ao arquivo da mesa


class InvitePreview(StrictModel):
    """O que um convite válido revela antes de entrar: o nome da mesa (o título da campanha), e nada mais."""

    title: str


class TableJoined(StrictModel):
    """A entrada numa mesa: o jogador, o token de convidado dele (que só aparece aqui) e a mesa.

    Quem entra já logado não recebe token: o assento é da conta.
    """

    player_id: Id
    token: str | None = None
    table: TableView


class CharacterPreview(StrictModel):
    """O que a criação mostra antes de salvar: a vida máxima, ou ``None`` se a fórmula sorteia (dados)."""

    max_hp: int | None
