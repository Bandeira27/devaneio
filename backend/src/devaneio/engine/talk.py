"""Conversa com um NPC por um tópico do autor: a fala, o teste do tópico (se houver) e o evento ``talk``.

O que a conversa muda não é decidido aqui: as regras do autor escutam o evento (``OnTalk``). Quem
orquestra compõe: o teste do tópico é um ``resolve_check`` comum, no log antes do ``talk``.
"""

from __future__ import annotations

from dataclasses import dataclass

from devaneio.rules import RuleSystem
from devaneio.schema import Campaign, Event, GameState, Npc, Topic

from .checks import CheckResult, resolve_check
from .conditions import HIT, holds
from .errors import EngineError
from .lookup import npc_ids_at, npc_locations


@dataclass(frozen=True)
class TalkResult:
    """O novo estado depois de uma conversa.

    ``check`` é o teste do tópico, se ele tinha um; ``passed`` é ``True`` sem teste.
    """

    state: GameState
    npc_id: str
    topic_id: str
    check: CheckResult | None
    passed: bool
    text: str


def talk(
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    *,
    character_id: str,
    npc_id: str,
    topic_id: str,
    said: str | None = None,
    reply: str | None = None,
) -> TalkResult:
    """Um personagem fala com um NPC do local sobre um tópico, com a fala escrita pelo autor.

    Recusa se o NPC não está aqui, está morto, não conversa, o tópico não existe, não está aberto
    ou não tem fala escrita. Com ``check``, rola o teste antes: o ``talk`` entra no log depois do
    ``check``, e a resposta é a fala do tópico se passou, ou a de falha se não. Não altera ``state``.

    ``said`` e ``reply`` vêm da conversa com o LLM: ``said`` é o que o jogador disse (no lugar do
    rótulo) e ``reply`` é a fala já limpa que substitui a do autor. Num tópico com teste, a fala do
    autor vale sempre (``reply`` é ignorada): o teste só é rolado aqui, depois de o texto existir.
    Sem fala escrita, o tópico só se conversa com ``reply``.
    """
    character = state.characters.get(character_id)
    if character is None:
        raise EngineError(f"personagem '{character_id}' não está no estado")
    npc, topics = _speaker(state, campaign, npc_id)
    topic = next((t for t in topics if t.id == topic_id), None)
    if topic is None:
        raise EngineError(_unavailable(state, rules, npc_id, topic_id))
    closed = _closed_reason(state, rules, npc_id, topic)
    if closed is not None:
        raise EngineError(closed)
    generated = reply if topic.check is None else None
    if not topic.text and generated is None:
        raise EngineError(f"tópico '{topic_id}' não tem fala escrita; só o mestre de IA o conversa")

    working, check = state, None
    if topic.check is not None:
        check = resolve_check(
            state,
            rules,
            character_id=character_id,
            skill_id=topic.check.skill,
            difficulty_id=topic.check.difficulty,
        )
        working = check.state
    passed = check is None or check.outcome in HIT
    # Passou: é a fala do NPC. Falhou: ``text_fail`` é narração do autor, não fala (nada de "NPC diz: «»").
    reply = (generated if generated is not None else topic.text) if passed else ""
    scene = "" if passed else topic.text_fail
    text = _line(character.name, npc.name, topic, reply, scene)

    data: dict[str, object] = {
        "actor_kind": "character",
        "actor_id": character_id,
        "npc_id": npc_id,
        # O alvo é o NPC: o filtro do log (``hidden_events``) esconde a conversa de quem não o vê.
        "target_kind": "npc",
        "target_id": npc_id,
        "npc_locations": npc_locations(state, ("npc", npc_id)),
        "topic_id": topic_id,
        "said": topic.label if said is None else said,
        "reply": reply,
        "scene": scene,
        "passed": passed,
    }
    if check is not None:
        data["outcome"] = check.outcome.value
    new_state = working.model_copy(deep=True)
    new_state.events.append(Event(turn=state.turn, kind="talk", text=text, data=data))
    return TalkResult(new_state, npc_id, topic_id, check, passed, text)


def talk_free(
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    *,
    character_id: str,
    npc_id: str,
    said: str,
    reply: str,
) -> TalkResult:
    """Uma conversa sem tópico com um NPC que conversa livremente (``free`` ou ``both``).

    Só texto e histórico: o evento não tem tópico (``topic_id`` vazio, ``free`` verdadeiro), não fecha
    nenhum tópico e as regras do autor não o escutam. NPC hostil não conversa assim (só os tópicos
    ``parley`` abrem a conversa com ele). ``said`` e ``reply`` já vêm limpos e com teto de quem chama.
    """
    character = state.characters.get(character_id)
    if character is None:
        raise EngineError(f"personagem '{character_id}' não está no estado")
    npc, _ = _speaker(state, campaign, npc_id)
    if npc.talk is None or npc.talk.mode == "lines":
        raise EngineError(f"npc '{npc_id}' só conversa por tópicos")
    if _hostile(state, rules, npc_id):
        raise EngineError(f"npc '{npc_id}' está hostil e não conversa")
    text = f"{character.name} conversou com {npc.name}: «{said}» {npc.name} diz: «{reply}»"
    data: dict[str, object] = {
        "actor_kind": "character",
        "actor_id": character_id,
        "npc_id": npc_id,
        "target_kind": "npc",
        "target_id": npc_id,
        "npc_locations": npc_locations(state, ("npc", npc_id)),
        "topic_id": "",
        "free": True,
        "said": said,
        "reply": reply,
        "passed": True,
    }
    new_state = state.model_copy(deep=True)
    new_state.events.append(Event(turn=state.turn, kind="talk", text=text, data=data))
    return TalkResult(new_state, npc_id, "", None, True, text)


def open_topics(
    state: GameState, campaign: Campaign, rules: RuleSystem, npc_id: str
) -> list[Topic]:
    """Os tópicos que o NPC aceita conversar agora, na ordem do autor.

    Vazio se o NPC não está aqui, está morto ou não conversa. Um NPC hostil só aceita os de
    ``parley``; os que dependem de ``when`` esperam as condições; os de ``once`` já conversados
    saem da lista.
    """
    try:
        _, topics = _speaker(state, campaign, npc_id)
    except EngineError:
        return []
    return [t for t in topics if _closed_reason(state, rules, npc_id, t) is None]


def _speaker(state: GameState, campaign: Campaign, npc_id: str) -> tuple[Npc, list[Topic]]:
    """O NPC da campanha com os tópicos dele, se ele está aqui, vivo e conversa."""
    live = state.npcs.get(npc_id)
    static = next((n for n in campaign.npcs if n.id == npc_id), None)
    if live is None or static is None:
        raise EngineError(f"npc '{npc_id}' não está no estado")
    if not live.alive:
        raise EngineError(f"npc '{npc_id}' está morto")
    if npc_id not in npc_ids_at(state, state.current_location_id):
        raise EngineError(f"npc '{npc_id}' não está aqui")
    if static.talk is None:
        raise EngineError(f"npc '{npc_id}' não conversa")
    return static, static.talk.topics


def _closed_reason(state: GameState, rules: RuleSystem, npc_id: str, topic: Topic) -> str | None:
    """Por que o tópico não pode ser conversado agora, ou ``None`` se pode."""
    if _hostile(state, rules, npc_id) and not topic.parley:
        return _unavailable(state, rules, npc_id, topic.id)
    if topic.once and _was_talked(state, npc_id, topic.id):
        return f"tópico '{topic.id}' já foi conversado"
    if _failed_this_turn(state, npc_id, topic.id):
        return f"tópico '{topic.id}' falhou neste turno; tente de novo no próximo"
    if not all(holds(condition, state, rules) for condition in topic.when):
        return _unavailable(state, rules, npc_id, topic.id)
    return None


def _hostile(state: GameState, rules: RuleSystem, npc_id: str) -> bool:
    return state.npcs[npc_id].disposition < rules.dispositions.hostile_below


def _unavailable(state: GameState, rules: RuleSystem, npc_id: str, topic_id: str) -> str:
    """A recusa do tópico fechado e do que não existe: a mesma, para o jogador não descobrir os que ainda não abriram."""
    if _hostile(state, rules, npc_id):
        return f"npc '{npc_id}' está hostil e não conversa sobre '{topic_id}'"
    return f"npc '{npc_id}' não conversa sobre '{topic_id}' agora"


def _was_talked(state: GameState, npc_id: str, topic_id: str) -> bool:
    """O grupo já conversou o tópico? Uma tentativa em que o teste falhou não conta."""
    return any(
        e.kind == "talk"
        and (e.data.get("npc_id"), e.data.get("topic_id")) == (npc_id, topic_id)
        and e.data.get("passed") is True
        for e in state.events
    )


def _failed_this_turn(state: GameState, npc_id: str, topic_id: str) -> bool:
    """Alguém do grupo já tentou o tópico neste turno e o teste falhou?

    Sem isso, uma falha não custaria nada: bastaria repetir o comando até passar. O tópico fecha
    para o grupo todo até o próximo turno; a tentativa que falhou continua sem gastar o ``once``.
    """
    return any(
        e.kind == "talk"
        and e.turn == state.turn
        and (e.data.get("npc_id"), e.data.get("topic_id")) == (npc_id, topic_id)
        and e.data.get("passed") is False
        for e in state.events
    )


def _line(character: str, npc: str, topic: Topic, reply: str, scene: str) -> str:
    # O rótulo é o nome do assunto, não uma fala: sem « », que a linha reserva ao que alguém diz.
    said = f"{character} falou com {npc} sobre o assunto {topic.label}."
    if reply:
        return f"{said} {npc} diz: «{reply}»"
    return f"{said} {scene}" if scene else f"{said} {npc} não se deixa convencer."
