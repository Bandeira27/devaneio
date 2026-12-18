"""Entrada de um personagem na partida."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass

from pydantic import ValidationError

from devaneio.rng import Rng
from devaneio.rules import (
    ExpressionError,
    RuleSystem,
    declared_resources,
    evaluate,
    has_dice,
    parse,
)
from devaneio.schema import Campaign, Character, Event, GameState

from .attributes import formula_values, resolve_attributes, resolve_resources
from .errors import EngineError


@dataclass(frozen=True)
class AddCharacterResult:
    """O novo estado com o personagem criado."""

    state: GameState
    character: Character
    text: str


def add_character(
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    *,
    character_id: str,
    name: str,
    attributes: Mapping[str, int] | None = None,
    inventory: Iterable[str] = (),
) -> AddCharacterResult:
    """Cria um personagem com atributos completos e hp pela fórmula do sistema.

    Atributos parciais completados pelos defaults do sistema (mín/máx de cada um e, se o sistema declara, a soma
    exata ``attribute_budget``); recursos do
    sistema e da campanha no ``default`` de cada um; o kit inicial da campanha antes do que foi pedido; hp = max_hp pela fórmula do sistema,
    consumindo o Rng do estado se ela tiver dados.
    """
    if character_id in state.characters:
        raise EngineError(f"personagem '{character_id}' já existe")
    who = f"personagem '{character_id}'"
    full = resolve_attributes(rules, attributes or {}, who)
    _check_budget(rules, full, who)
    resources = resolve_resources(declared_resources(rules, campaign), {}, who)

    rng = Rng(state.rng_seed, state.rng_draws)
    try:
        max_hp = evaluate(parse(rules.max_hp), formula_values(full, resources), rng).total
    except ExpressionError as exc:
        raise EngineError(f"max_hp de '{character_id}': {exc}") from exc
    if max_hp < 1:
        raise EngineError(f"max_hp de '{character_id}' deu {max_hp}; precisa ser >= 1")

    try:
        character = Character(
            id=character_id,
            name=name,
            attributes=full,
            hp=max_hp,
            max_hp=max_hp,
            resources=resources,
            inventory=[*campaign.starting_kit, *inventory],
        )
    except ValidationError as exc:
        raise EngineError(f"personagem '{character_id}' inválido: {exc}") from exc

    attrs_text = ", ".join(f"{k} {v}" for k, v in full.items())
    text = f"{name} entra na aventura ({attrs_text}; hp {max_hp})."
    new_state = state.model_copy(deep=True)
    new_state.characters[character_id] = character
    new_state.rng_draws = rng.draws
    new_state.events.append(
        Event(
            turn=state.turn,
            kind="character_joined",
            text=text,
            data={"character_id": character_id, "attributes": full, "max_hp": max_hp},
        )
    )
    return AddCharacterResult(new_state, character, text)


def _check_budget(rules: RuleSystem, attributes: Mapping[str, int], who: str) -> None:
    """O personagem de jogador gasta exatamente o total do sistema, se ele tiver um (NPCs não passam por aqui)."""
    budget = rules.attribute_budget
    if budget is None:
        return
    spent = sum(attributes.values())
    if spent == budget:
        return
    gap = abs(budget - spent)
    many = gap != 1
    verb = ("faltam" if many else "falta") if spent < budget else ("passam" if many else "passa")
    raise EngineError(
        f"{who}: atributos somam {spent}; o sistema pede exatamente {budget} "
        f"({verb} {gap} {'pontos' if many else 'ponto'})"
    )


def preview_max_hp(
    campaign: Campaign,
    rules: RuleSystem,
    attributes: Mapping[str, int],
    *,
    resources: Mapping[str, int] | None = None,
    who: str = "personagem novo",
) -> int | None:
    """A vida máxima que a fórmula daria com esses atributos e recursos de partida, para as telas de criação.

    ``resources`` são os valores iniciais dados (os ausentes valem o padrão), como nos de um NPC da campanha.
    ``None`` se a fórmula tem dados: o valor sai de um sorteio na criação e prever gastaria o Rng. Atributo ou
    recurso desconhecido ou fora dos limites é ``EngineError``, como em ``add_character`` e ``initial_state``.
    """
    full = resolve_attributes(rules, attributes, who)
    resources = resolve_resources(declared_resources(rules, campaign), resources or {}, who)
    node = parse(rules.max_hp)
    if has_dice(node):
        return None
    try:
        return evaluate(node, formula_values(full, resources), Rng(0, 0)).total
    except ExpressionError as exc:
        raise EngineError(f"max_hp: {exc}") from exc
