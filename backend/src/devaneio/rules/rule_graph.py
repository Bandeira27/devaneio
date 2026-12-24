"""Ciclos entre regras, vistos na autoria: "esta regra produz um evento que dispara aquela".

Um ciclo nem sempre é um laço (``estafa`` baixa o Estresse e para), por isso a decisão é do autor:
ou muda uma regra, ou confirma que o ciclo termina em ``cycle_ack``, com os ids daquele ciclo e o
motivo. A confirmação vale só para aquele ciclo; se as regras mudarem e o ciclo for outro, ela
volta a ser pedida. A análise olha só o efeito direto de cada regra (o marco que um recurso faz
ativar depende de valores, que a carga não conhece): o que escapar, a trava do motor segura.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Literal, NamedTuple

from devaneio.schema import (
    BeatEffect,
    ChangeResource,
    DamageEffect,
    Effect,
    HealEffect,
    ItemEffect,
    OnBeat,
    OnCheck,
    OnItem,
    OnResourceChanged,
    OnReveal,
    Resource,
    RevealFact,
    Rule,
    RuleCheck,
    SetResource,
    Trigger,
    can_see,
    walk_effects,
)

# O evento que cada efeito de marco produz.
_BEAT_EVENTS = {
    "activate_beat": "beat_activated",
    "complete_beat": "beat_done",
    "fail_beat": "beat_failed",
}


@dataclass(frozen=True)
class Cycle:
    """Regras que se disparam em roda, na ordem em que a análise as achou, e se o autor confirmou que a roda termina."""

    rules: tuple[str, ...]
    confirmed: bool


def rule_cycles(
    rules: Sequence[Rule], resources: Mapping[str, Resource], *, only: frozenset[str] | None = None
) -> list[Cycle]:
    """Os ciclos entre as regras, confirmados ou não.

    ``only`` limita aos ciclos que tenham alguma dessas regras (os da campanha, sem os só do sistema).
    """
    return _with_confirmation(rules, _all_cycles(rules, resources), only)


def _with_confirmation(
    rules: Sequence[Rule], cycles: list[list[str]], only: frozenset[str] | None
) -> list[Cycle]:
    confirmed = {frozenset(r.cycle_ack.cycle) for r in rules if r.cycle_ack is not None}
    return [
        Cycle(tuple(cycle), frozenset(cycle) in confirmed)
        for cycle in cycles
        if only is None or only.intersection(cycle)
    ]


def cycle_errors(
    rules: Sequence[Rule], resources: Mapping[str, Resource], *, only: frozenset[str] | None = None
) -> list[str]:
    """Os ciclos sem confirmação e as confirmações de ciclos que não existem mais.

    ``only`` limita aos ciclos (e confirmações) que tenham alguma dessas regras: a campanha confere
    os que envolvem as regras dela, e os só do sistema ficam com a carga do sistema.
    """
    return [issue.message for issue in cycle_issues(rules, resources, only=only)]


class CycleIssue(NamedTuple):
    """Um erro de ciclo: a regra dona dele, se é ciclo sem confirmação ou confirmação velha, as regras e a frase."""

    rule_id: str
    kind: Literal["rule_cycle", "rule_ack_stale"]
    rules: tuple[str, ...]
    message: str


def cycle_issues(
    rules: Sequence[Rule], resources: Mapping[str, Resource], *, only: frozenset[str] | None = None
) -> list[CycleIssue]:
    """Os mesmos erros de ``cycle_errors``, cada um com a regra a que pertence.

    A do ciclo é a primeira dele que está em ``only`` (ou a primeira); a da confirmação velha é a que a guarda.
    """
    errors: list[CycleIssue] = []
    every = _all_cycles(rules, resources)
    for found in _with_confirmation(rules, every, only):
        if found.confirmed:
            continue
        cycle = found.rules
        if len(cycle) == 1:
            how = f"a regra '{cycle[0]}' dispara a si mesma"
        elif len(cycle) == 2:
            how = f"'{cycle[0]}' dispara '{cycle[1]}' e '{cycle[1]}' dispara '{cycle[0]}'"
        else:  # a ordem do componente não é um caminho: só se diz quem está na roda
            how = "estas regras se disparam entre si: " + ", ".join(f"'{r}'" for r in cycle)
        owner = next((r for r in cycle if only is None or r in only), cycle[0])
        errors.append(
            CycleIssue(
                owner,
                "rule_cycle",
                tuple(cycle),
                f"regras em ciclo, {how}. Mude uma delas ou confirme que o ciclo termina em "
                f"cycle_ack de uma delas, com cycle {sorted(cycle)} e o motivo",
            )
        )
    real = {frozenset(c) for c in every}
    for rule in rules:
        ack = rule.cycle_ack
        if (
            ack is not None
            and (only is None or rule.id in only)
            and frozenset(ack.cycle) not in real
        ):
            errors.append(
                CycleIssue(
                    rule.id,
                    "rule_ack_stale",
                    (rule.id,),
                    f"regra '{rule.id}': cycle_ack confirma o ciclo {sorted(ack.cycle)}, que não "
                    "existe mais; tire a confirmação ou confira o ciclo",
                )
            )
    return errors


def _all_cycles(rules: Sequence[Rule], resources: Mapping[str, Resource]) -> list[list[str]]:
    """Todos os ciclos: componentes com mais de uma regra, ou uma regra que dispara a si mesma."""
    edges = {rule.id: _fired_by(rule, rules, resources) for rule in rules}
    return [c for c in _components(edges) if len(c) > 1 or c[0] in edges[c[0]]]


def _fired_by(rule: Rule, rules: Iterable[Rule], resources: Mapping[str, Resource]) -> set[str]:
    """As regras que algum efeito de ``rule`` pode disparar."""
    return {
        other.id
        for placed in walk_effects(rule)
        for other in rules
        if _triggers(placed.effect, other.on, resources)
    }


def _triggers(
    effect: Effect | RuleCheck, trigger: Trigger, resources: Mapping[str, Resource]
) -> bool:
    """O evento que o efeito produz casa com o gatilho (filtro ausente casa com tudo)."""
    if isinstance(effect, RuleCheck):
        # O resultado depende do dado: o filtro de passar ou falhar sempre pode casar.
        return isinstance(trigger, OnCheck) and trigger.skill_id in (None, effect.skill)
    if isinstance(effect, (ChangeResource, SetResource)):
        resource = resources.get(effect.resource)
        # Mudança de recurso que o grupo não vê não dispara regra (o efeito a revelaria).
        if resource is None or not can_see(resource, host=False, owner=False):
            return False
        return isinstance(trigger, OnResourceChanged) and trigger.resource in (
            None,
            effect.resource,
        )
    if isinstance(effect, DamageEffect):
        return trigger.event == "damage"
    if isinstance(effect, HealEffect):
        return trigger.event == "heal"
    if isinstance(effect, ItemEffect):
        event = "item_gained" if effect.effect == "give_item" else "item_lost"
        return (
            isinstance(trigger, OnItem)
            and trigger.event == event
            and trigger.item in (None, effect.item)
        )
    if isinstance(effect, RevealFact):
        return isinstance(trigger, OnReveal) and trigger.fact_id in (None, effect.fact_id)
    if isinstance(effect, BeatEffect):
        return (
            isinstance(trigger, OnBeat)
            and trigger.event == _BEAT_EVENTS[effect.effect]
            and trigger.beat_id in (None, effect.beat_id)
        )
    return False  # disposição não é gatilho


def _components(edges: Mapping[str, set[str]]) -> list[list[str]]:
    """Componentes fortemente conexos (Tarjan, sem recursão), cada um na ordem em que foi achado."""
    index: dict[str, int] = {}
    low: dict[str, int] = {}
    on_stack: set[str] = set()
    stack: list[str] = []
    found: list[list[str]] = []
    counter = 0
    for root in edges:
        if root in index:
            continue
        work: list[tuple[str, list[str]]] = [(root, sorted(edges[root]))]
        index[root] = low[root] = counter
        counter += 1
        stack.append(root)
        on_stack.add(root)
        while work:
            node, pending = work[-1]
            if pending:
                nxt = pending.pop(0)
                if nxt not in index:
                    index[nxt] = low[nxt] = counter
                    counter += 1
                    stack.append(nxt)
                    on_stack.add(nxt)
                    work.append((nxt, sorted(edges.get(nxt, set()))))
                elif nxt in on_stack:
                    low[node] = min(low[node], index[nxt])
                continue
            work.pop()
            if work:
                parent = work[-1][0]
                low[parent] = min(low[parent], low[node])
            if low[node] == index[node]:
                component: list[str] = []
                while True:
                    member = stack.pop()
                    on_stack.discard(member)
                    component.append(member)
                    if member == node:
                        break
                found.append(list(reversed(component)))
    return found
