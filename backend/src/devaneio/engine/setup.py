"""Criação do estado inicial de uma partida a partir da campanha e do sistema de regras."""

from __future__ import annotations

from collections.abc import Iterable

from devaneio.rng import Rng
from devaneio.rules import ExpressionError, RuleSystem, declared_resources, evaluate, parse
from devaneio.schema import BeatStatus, Campaign, Character, GameState, NpcState

from .attributes import formula_values, resolve_attributes, resolve_resources
from .errors import EngineError
from .known import note_known


def initial_state(
    campaign: Campaign,
    rules: RuleSystem,
    rng_seed: int,
    characters: Iterable[Character] = (),
) -> GameState:
    """Cria o estado inicial de uma campanha.

    Turno 0, NPCs nos locais de origem com atributos e recursos completos (campanha + defaults)
    e hp = max_hp pela fórmula do sistema; todos os marcos pendentes (quem ativa marcos é o
    diretor de narrativa).

    Se a fórmula de max_hp tiver dados, os sorteios saem do mesmo Rng do estado e ``rng_draws``
    reflete isso. Atributo de NPC inválido para o sistema é ``EngineError``.
    """
    rng = Rng(rng_seed)
    max_hp_formula = parse(rules.max_hp)
    resources = declared_resources(rules, campaign)

    npcs: dict[str, NpcState] = {}
    for npc in campaign.npcs:
        attributes = resolve_attributes(rules, npc.attributes, f"npc '{npc.id}'")
        npc_resources = resolve_resources(resources, npc.resources, f"npc '{npc.id}'")
        try:
            max_hp = evaluate(max_hp_formula, formula_values(attributes, npc_resources), rng).total
        except ExpressionError as exc:
            raise EngineError(f"max_hp de '{npc.id}': {exc}") from exc
        if max_hp < 1:
            raise EngineError(f"max_hp de '{npc.id}' deu {max_hp}; precisa ser >= 1")
        npcs[npc.id] = NpcState(
            hp=max_hp,
            max_hp=max_hp,
            attributes=attributes,
            resources=npc_resources,
            disposition=npc.disposition,
            location_id=npc.location_id,
        )

    state = GameState(
        campaign_id=campaign.id,
        rng_seed=rng_seed,
        rng_draws=rng.draws,
        current_location_id=campaign.start_location_id,
        characters={c.id: c for c in characters},
        npcs=npcs,
        beats={b.id: BeatStatus.PENDING for b in campaign.beats},
    )
    return note_known(state)


def sync_resources(state: GameState, campaign: Campaign, rules: RuleSystem) -> GameState:
    """O estado de uma partida salva com os recursos que o conteúdo declara agora.

    Recurso novo entra para quem já está jogando no valor em que entraria numa partida nova: o
    inicial que o NPC declara na campanha, senão o ``default``. Recurso que saiu do conteúdo sai da
    ficha; valor fora dos limites atuais vai para o limite mais perto. Sem evento: é a partida se
    ajustando ao conteúdo, não algo que aconteceu nela. Não muta a entrada.
    """
    declared = declared_resources(rules, campaign)
    npc_starts = {n.id: n.resources for n in campaign.npcs}

    def synced(values: dict[str, int], start: dict[str, int]) -> dict[str, int]:
        return {
            r.id: min(r.max, max(r.min, values.get(r.id, start.get(r.id, r.default))))
            for r in declared
        }

    new_state = state.model_copy(deep=True)
    for character in new_state.characters.values():
        character.resources = synced(character.resources, {})
    for npc_id, npc in new_state.npcs.items():
        npc.resources = synced(npc.resources, npc_starts.get(npc_id, {}))
    return new_state
