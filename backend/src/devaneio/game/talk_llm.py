"""Conversa com um NPC pelo LLM: propor (fora do lock da mesa) e aplicar (sob o lock).

O LLM escolhe o tópico e dá a voz do NPC, mas quem decide é o motor: ``run_talk`` só aplica o que o
``talk`` ou o ``talk_free`` aceitam no estado de então. Propor não muda nada na sessão.
"""

from __future__ import annotations

from dataclasses import dataclass, replace

from devaneio.engine import EngineError, conversation, open_topics, talk, talk_free
from devaneio.llm import (
    LlmError,
    build_reply_messages,
    clean_said,
    pick_topic,
    speak_as_npc,
)
from devaneio.schema import Character, Npc, Topic

from .commands import CommandError
from .commands.actors import ensure_can_act, resolve_actor
from .commands.settle import settle
from .freeform import LlmUnavailableError
from .session import Session

HISTORY = 12  # as últimas trocas que vão ao prompt


@dataclass(frozen=True)
class TalkProposal:
    """O que o LLM propôs para a conversa: o tópico (vazio se não houve), a fala gerada e o que o jogador disse.

    ``reply`` vazia quer dizer "vale a fala do autor": é o caso de tópico com teste, cuja fala só se
    conhece depois de rolar o dado.
    """

    topic_id: str
    reply: str
    said: str
    costs_action: bool = False  # o tópico escolhido gasta a ação principal do turno


def propose_talk(
    session: Session,
    *,
    actor: str,
    npc_id: str,
    text: str,
    include_private: bool = False,
) -> TalkProposal:
    """Faz as duas chamadas ao LLM e devolve a proposta, sem mudar a partida.

    ``CommandError`` se o NPC não conversa assim agora; ``LlmUnavailableError`` se o servidor de LLM
    falha. ``include_private`` leva ao modelo o que só o anfitrião sabe sobre o NPC (``--secrets``).
    """
    if session.llm is None:
        raise CommandError("o LLM não está configurado")
    character, npc, topics, can_chat = ensure_talk(session, actor, npc_id)
    said = clean_said(text)
    if not said:
        raise CommandError("diga algo ao NPC")
    characters = session.state.characters
    history = [
        (
            characters[x.character_id].name if x.character_id in characters else x.character_id,
            x.said,
            x.reply,
        )
        for x in conversation(session.state, npc_id, limit=HISTORY)
    ]
    voice = npc.talk.voice if npc.talk else ""
    try:
        chosen = None
        if topics:
            chosen = pick_topic(
                session.llm,
                npc_name=npc.name,
                player_name=character.name,
                topics=[(t.id, t.label) for t in topics],
                exchanges=history,
                said=said,
            )
        topic = next((t for t in topics if t.id == chosen), None)
        if topic is not None and topic.check is not None and not topic.text:
            topic = None  # a fala do teste é a do autor, e ela não existe: vira conversa sem tópico
        if topic is None and not can_chat:
            raise CommandError(f"npc '{npc_id}' está hostil e não conversa")
        if topic is not None and topic.check is not None:
            return TalkProposal(topic.id, "", said, topic.costs_action)  # a fala vem do teste
        here = next(
            loc for loc in session.campaign.locations if loc.id == session.state.current_location_id
        )
        messages = build_reply_messages(
            npc_name=npc.name,
            description=npc.description,
            voice=voice,
            place=f"{here.name}. {here.description}",
            player_name=character.name,
            exchanges=history,
            said=said,
            base=topic.text if topic else "",
            secrets=_secrets(session, npc) if include_private else (),
        )
        reply = speak_as_npc(session.llm, messages)
    except LlmError as exc:
        raise LlmUnavailableError(f"o LLM falhou: {exc}") from None
    return TalkProposal(
        topic.id if topic else "", reply, said, topic is not None and topic.costs_action
    )


def ensure_talk(
    session: Session, actor: str, npc_id: str
) -> tuple[Character, Npc, list[Topic], bool]:
    """Confere que o personagem pode puxar conversa livre com o NPC agora, sem chamar o LLM.

    Devolve o personagem, o NPC, os tópicos abertos e se ele aceita conversa sem tópico. ``CommandError``
    se o personagem está fora de combate ou o NPC não está aqui, está morto, não conversa ou só
    conversa por falas escritas.
    """
    character = resolve_actor(session, actor)
    ensure_can_act(session, character)
    npc, topics, can_chat = _options(session, npc_id)
    if not can_chat and not topics:
        raise CommandError(f"npc '{npc_id}' está hostil e não conversa")
    return character, npc, topics, can_chat


def run_talk(
    session: Session, proposal: TalkProposal, *, actor: str, npc_id: str
) -> tuple[Session, str]:
    """Aplica a proposta no estado atual: ``(sessão nova, texto)``, ou ``CommandError`` se o motor a recusa agora.

    É a revalidação da conversa: o estado pode ter mudado desde a proposta (tópico já conversado,
    NPC que saiu), e então nada é gravado.
    """
    character = resolve_actor(session, actor)
    ensure_can_act(session, character)
    try:
        if proposal.topic_id:
            result = talk(
                session.state,
                session.campaign,
                session.rules,
                character_id=character.id,
                npc_id=npc_id,
                topic_id=proposal.topic_id,
                said=proposal.said,
                reply=proposal.reply or None,
            )
        else:
            result = talk_free(
                session.state,
                session.campaign,
                session.rules,
                character_id=character.id,
                npc_id=npc_id,
                said=proposal.said,
                reply=proposal.reply,
            )
    except EngineError as exc:
        raise CommandError(str(exc)) from None
    text = result.text if result.check is None else f"{result.check.text}\n{result.text}"
    state, story = settle(session, result.state, since=len(session.state.events), story=True)
    return replace(session, state=state), "\n".join([text, *story])


def _options(session: Session, npc_id: str) -> tuple[Npc, list[Topic], bool]:
    """O NPC, os tópicos que ele aceita agora e se aceita conversa sem tópico.

    ``CommandError`` se ele não está aqui, está morto, não conversa ou só conversa por falas escritas.
    """
    state, campaign = session.state, session.campaign
    topics = open_topics(state, campaign, session.rules, npc_id)
    npc = next((n for n in campaign.npcs if n.id == npc_id), None)
    live = state.npcs.get(npc_id)
    if npc is None or live is None or npc.talk is None or not live.alive:
        raise CommandError(f"npc '{npc_id}' não está aqui")
    if npc.talk.mode == "lines":
        raise CommandError(f"npc '{npc_id}' só conversa por tópicos")
    here = state.current_location_id
    if live.location_id != here:
        raise CommandError(f"npc '{npc_id}' não está aqui")
    hostile = live.disposition < session.rules.dispositions.hostile_below
    return npc, topics, not hostile


def _secrets(session: Session, npc: Npc) -> list[str]:
    """O que só o anfitrião sabe sobre o NPC: notas privadas e fatos dele ainda ocultos."""
    campaign, state = session.campaign, session.state
    return [
        *npc.private_notes,
        *(f.text for f in campaign.facts if f.about == npc.id and f.id not in state.revealed_facts),
    ]
