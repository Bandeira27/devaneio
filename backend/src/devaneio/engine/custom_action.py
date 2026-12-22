"""Rodar uma ação própria do autor: os passos dela, em ordem, sobre o estado.

Pura como as outras ações: recebe o estado, devolve estado novo e os textos, sem I/O; os dados saem do ``Rng`` do
estado. Cada passo delega a uma ação que já existe (``effects.py``, ``resolve_check``, ``move``). Se um passo recusa
(``EngineError``: um teste de habilidade que não existe, um movimento sem conexão), a ação inteira é recusada e o
estado de entrada segue como estava. Um efeito que não se aplica (curar quem está cheio) é pulado, como nas regras.
Quem dispara é o comando ``usar`` (``game``); as regras veem os eventos da ação depois, como em qualquer comando.
"""

from __future__ import annotations

from dataclasses import dataclass

from devaneio.rules import RuleSystem
from devaneio.schema import Action, Campaign, CheckStep, Event, GameState, MoveStep, Step

from .checks import resolve_check
from .conditions import PASSED
from .effects import Who, apply_effect_lean
from .errors import EngineError
from .known import reachable_location_ids
from .lookup import npc_ids_at, npc_locations
from .movement import move


@dataclass(frozen=True)
class ActionResult:
    """O estado depois da ação e os textos, um por linha (o primeiro é o de ``action_used``)."""

    state: GameState
    text: str


def use_action(
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    action: Action,
    *,
    character_id: str | None = None,
    param_id: str | None = None,
) -> ActionResult:
    """Roda os passos de ``action`` para ``character_id`` (``None`` na ação do anfitrião) sobre o alvo ``param_id``.

    Acrescenta ``action_used`` ao log antes dos eventos dos passos. ``EngineError`` se falta quem usa, se o alvo não
    bate com o que a ação pede, ou se um passo é recusado.
    """
    actor = _actor(state, action, character_id)
    chosen = _param(state, campaign, action, param_id)
    texts = [_announce(state, action, actor, chosen.name)]
    current = _logged(state, action, actor, chosen.who, texts[0])
    for step in action.steps:
        current, more = _run(step, current, campaign, rules, actor=actor, chosen=chosen)
        texts += more
    return ActionResult(current, "\n".join(texts))


def _actor(state: GameState, action: Action, character_id: str | None) -> Who | None:
    if character_id is None:
        if action.role == "action":
            raise EngineError(f"a ação '{action.id}' é de um personagem: diga quem a usa")
        return None
    if character_id not in state.characters:
        raise EngineError(f"personagem '{character_id}' não está no estado")
    return ("character", character_id)


@dataclass(frozen=True)
class _Chosen:
    """O alvo escolhido: quem (personagem ou NPC), o local (id) e o nome para o texto; tudo ``None`` sem alvo."""

    who: Who | None = None
    place: str | None = None
    name: str | None = None


def _param(state: GameState, campaign: Campaign, action: Action, param_id: str | None) -> _Chosen:
    """O alvo escolhido; recusa o que não bate com o ``param`` da ação."""
    if action.param is None:
        if param_id is not None:
            raise EngineError(f"a ação '{action.id}' não pede alvo")
        return _Chosen()
    if param_id is None:
        raise EngineError(f"a ação '{action.id}' pede um alvo ({_KINDS[action.param]})")
    if action.param == "location":
        place = next((loc for loc in campaign.locations if loc.id == param_id), None)
        # O anúncio da ação de um personagem diz o nome do local a todos: só vale o que o grupo já sabe, e o que ele
        # não conhece responde como o que não existe.
        if action.role == "action" and (
            place is None or param_id not in reachable_location_ids(state, campaign)
        ):
            raise EngineError(f"o grupo não conhece o local '{param_id}'")
        if place is None:
            raise EngineError(f"local '{param_id}' não existe na campanha")
        return _Chosen(place=param_id, name=place.name)
    if action.param == "character":
        character = state.characters.get(param_id)
        if character is None:
            raise EngineError(f"personagem '{param_id}' não existe nesta partida")
        return _Chosen(who=("character", param_id), name=character.name)
    npc = next((n for n in campaign.npcs if n.id == param_id), None)
    # Quem não existe e quem está noutro local respondem igual: a mensagem não revela o que o jogador não vê.
    if (
        npc is None
        or param_id not in state.npcs
        or param_id not in npc_ids_at(state, state.current_location_id)
    ):
        raise EngineError(f"npc '{param_id}' não está aqui")
    return _Chosen(who=("npc", param_id), name=npc.name)


_KINDS = {"npc": "um NPC daqui", "character": "um personagem", "location": "um local"}


def _announce(state: GameState, action: Action, actor: Who | None, target_name: str | None) -> str:
    who = state.characters[actor[1]].name if actor is not None else "O anfitrião"
    text = f"{who} usou {action.name}"
    if target_name is not None:
        text += f" para {target_name}" if action.param == "location" else f" em {target_name}"
    return text + "."


def _logged(
    state: GameState, action: Action, actor: Who | None, param: Who | None, text: str
) -> GameState:
    data: dict[str, object] = {"action_id": action.id}
    if actor is not None:
        data |= {"actor_kind": actor[0], "actor_id": actor[1]}
    if param is not None:
        data |= {
            "target_kind": param[0],
            "target_id": param[1],
            "npc_locations": npc_locations(state, param),
        }
    new_state = state.model_copy(deep=True)
    new_state.events.append(Event(turn=state.turn, kind="action_used", text=text, data=data))
    return new_state


def _run(
    step: Step,
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    *,
    actor: Who | None,
    chosen: _Chosen,
) -> tuple[GameState, list[str]]:
    """Um passo: o teste (e o ramo que ele escolhe), o movimento ou um efeito."""
    if isinstance(step, CheckStep):
        if actor is None:
            raise EngineError("só um personagem faz teste de habilidade")
        result = resolve_check(
            state, rules, character_id=actor[1], skill_id=step.skill, difficulty_id=step.difficulty
        )
        branch = step.on_pass if result.outcome.value in PASSED else step.on_fail
        texts = [result.text]
        state = result.state
        for leaf in branch:
            state, more = _run(leaf, state, campaign, rules, actor=actor, chosen=chosen)
            texts += more
        return state, texts
    if isinstance(step, MoveStep):
        destination = step.to_location_id or chosen.place
        moved = move(state, campaign, to_location_id=destination or "")
        return moved.state, [moved.text]
    return apply_effect_lean(step, state, campaign, rules, actor, param=chosen.who)
