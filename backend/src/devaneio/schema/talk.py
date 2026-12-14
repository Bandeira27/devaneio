"""Diálogo com NPC: o que o autor escreve para um NPC conversar (modo, voz e tópicos).

O que a conversa muda não mora aqui: são as regras "quando... então..." do autor, com o gatilho ``talk``
(``rule.py``). Um tópico é também o que o mestre de IA escolhe nos modos com conversa livre: ele aponta
um tópico que existe, nunca inventa efeito.
"""

from typing import Literal

from pydantic import Field, model_validator

from .common import Id, StrictModel
from .condition_types import Condition

MAX_TOPICS = 20
MAX_TOPIC_LABEL = 60
MAX_TOPIC_TEXT = 600
MAX_VOICE = 300

# ``lines``: só as falas do autor. ``free``: conversa livre com o mestre de IA. ``both``: o autor
# escreve a base e o mestre de IA a adapta à voz do NPC.
TalkMode = Literal["lines", "free", "both"]


class TopicCheck(StrictModel):
    """O teste que o próprio ``falar`` rola para o tópico: a habilidade e a dificuldade do sistema de regras."""

    skill: Id
    difficulty: Id


class Topic(StrictModel):
    """Um assunto que o NPC aceita conversar.

    ``label`` é o que o jogador vê; ``text``, a fala do autor (só pode faltar no modo ``free``);
    ``when`` libera o tópico (as condições dos marcos); ``once`` faz o efeito valer uma vez só;
    ``parley`` deixa o tópico valer com o NPC hostil; ``costs_action`` faz a conversa gastar a ação
    principal do turno (por padrão é de graça); ``check`` é um teste rolado ao falar, e ``text_fail``
    a fala se ele falha.
    """

    id: Id
    label: str = Field(min_length=1, max_length=MAX_TOPIC_LABEL)
    text: str = Field(default="", max_length=MAX_TOPIC_TEXT)
    text_fail: str = Field(default="", max_length=MAX_TOPIC_TEXT)
    when: list[Condition] = []
    once: bool = True
    parley: bool = False
    costs_action: bool = False
    check: TopicCheck | None = None

    @model_validator(mode="after")
    def _failure_line_needs_a_check(self) -> "Topic":
        if self.text_fail and self.check is None:
            raise ValueError(f"tópico '{self.id}': text_fail só vale com check")
        return self


class NpcTalk(StrictModel):
    """Como um NPC conversa: o modo, a voz (para o mestre de IA) e os tópicos.

    ``voice`` só vai ao mestre de IA, nos modos ``free`` e ``both``.
    """

    mode: TalkMode = "lines"
    voice: str = Field(default="", max_length=MAX_VOICE)
    topics: list[Topic] = Field(default=[], max_length=MAX_TOPICS)

    @model_validator(mode="after")
    def _authored_modes_need_authored_text(self) -> "NpcTalk":
        if self.mode not in ("lines", "both"):
            return self
        if not self.topics:
            raise ValueError("neste modo de conversa o NPC precisa de ao menos um assunto")
        for topic in self.topics:
            if not topic.text:
                raise ValueError(
                    f"o assunto “{topic.label}” precisa da fala do NPC neste modo de conversa "
                    "(só a conversa livre dispensa)"
                )
        return self
