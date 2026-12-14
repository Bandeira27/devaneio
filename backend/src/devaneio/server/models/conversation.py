"""A conversa com um NPC como o grupo a lê: os tópicos abertos e o histórico público."""

from __future__ import annotations

from typing import Literal

from devaneio.engine import conversation, npc_ids_at, open_topics
from devaneio.rules import RuleSystem
from devaneio.schema import Campaign, GameState, Id, StrictModel

# O teto de trocas que a mesa devolve (o prompt do LLM usa menos; ver ``docs/desenho-dialogo.md``).
MAX_EXCHANGES = 50


class ConversationTopic(StrictModel):
    """Um assunto que o NPC aceita agora. O texto da fala fica de fora: só aparece ao ser dito.

    ``check_skill`` é o nome da perícia que o teste do assunto pede (``None`` se não há teste).
    """

    id: Id
    label: str
    check: bool
    check_skill: str | None
    costs_action: bool


class ConversationLine(StrictModel):
    """Uma troca: o que o personagem disse (o rótulo do tópico) e o que o NPC respondeu."""

    turn: int
    character_id: Id
    character_name: str
    topic_id: str  # vazio na conversa sem tópico
    said: str
    reply: str
    scene: str = ""  # narração da falha do tópico; vazia quando o NPC falou
    passed: bool


class ConversationView(StrictModel):
    """A conversa de um NPC com o grupo.

    Pública, igual para todos os papéis (a conversa é de todos, ver ``docs/desenho-dialogo.md``).
    ``mode`` é ``None`` se o NPC não conversa; ``open_topics`` só tem os de fala escrita e fica
    vazio se o NPC não está com o grupo, está morto ou nada está aberto.
    """

    npc_id: Id
    npc_name: str
    mode: Literal["lines", "free", "both"] | None
    here: bool
    open_topics: list[ConversationTopic]
    exchanges: list[ConversationLine]

    @classmethod
    def of(
        cls, campaign: Campaign, state: GameState, rules: RuleSystem, npc_id: str
    ) -> ConversationView:
        """A conversa do NPC (que precisa existir na campanha) no estado atual."""
        npc = next(n for n in campaign.npcs if n.id == npc_id)
        topics = [t for t in open_topics(state, campaign, rules, npc_id) if t.text]
        skill_names = {s.id: s.name for s in rules.skills}
        return cls(
            npc_id=npc.id,
            npc_name=npc.name,
            mode=npc.talk.mode if npc.talk else None,
            here=npc_id in npc_ids_at(state, state.current_location_id),
            open_topics=[
                ConversationTopic(
                    id=t.id,
                    label=t.label,
                    check=t.check is not None,
                    check_skill=(
                        None if t.check is None else skill_names.get(t.check.skill, t.check.skill)
                    ),
                    costs_action=t.costs_action,
                )
                for t in topics
            ],
            exchanges=[
                ConversationLine(
                    turn=x.turn,
                    character_id=x.character_id,
                    character_name=(
                        state.characters[x.character_id].name
                        if x.character_id in state.characters
                        else x.character_id
                    ),
                    topic_id=x.topic_id,
                    said=x.said,
                    reply=x.reply,
                    scene=x.scene,
                    passed=x.passed,
                )
                for x in conversation(state, npc_id, limit=MAX_EXCHANGES)
            ],
        )
