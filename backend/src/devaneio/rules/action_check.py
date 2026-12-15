"""Conferência das ações próprias na carga: o que elas citam existe, o alvo escolhido bate e o papel combina.

As fórmulas dos passos passam por ``iter_formulas`` (``validation.py``); aqui ficam as referências, o alvo escolhido
(``param``) e o papel. Os mesmos ids de ``rule_check`` são citados pelo mesmo ``Citations``.
"""

from __future__ import annotations

from collections.abc import Iterable, Iterator
from typing import NamedTuple

from devaneio.schema import (
    Action,
    BeatEffect,
    ChangeDisposition,
    ChangeResource,
    CheckStep,
    DamageEffect,
    HealEffect,
    ItemEffect,
    MoveStep,
    RevealFact,
    SetResource,
    Step,
)
from devaneio.schema.action import Leaf

from .rule_check import Citations, Known, holder_errors

_TARGETED = (ChangeResource, SetResource, DamageEffect, HealEffect, ChangeDisposition, ItemEffect)


class ActionIssue(NamedTuple):
    """Um problema de uma ação: ``step`` é o passo de nível alto (de 0), ou ``None`` se é da ação toda."""

    action_id: str
    step: int | None
    message: str


def action_errors(actions: Iterable[Action], where: str, known: Known) -> list[str]:
    """Os problemas de cada ação; ``where`` diz de onde elas são ("sistema", "campanha")."""
    return [issue.message for issue in action_issues(actions, where, known)]


def action_issues(actions: Iterable[Action], where: str, known: Known) -> list[ActionIssue]:
    """Os mesmos problemas de ``action_errors``, cada um com a ação e o passo a que pertence."""
    issues: list[ActionIssue] = []
    for action in actions:
        issues += [
            ActionIssue(action.id, step, message)
            for step, message in _one(action, f"ação '{action.id}' ({where})", known)
        ]
    return issues


def walk_steps(action: Action) -> Iterator[tuple[int, int, Step | Leaf]]:
    """Cada passo na ordem em que a ação o lê: ``(posição de nível alto, número do passo de 1, passo)``.

    O teste vem antes dos passos dos ramos dele; o número é o que a frase e os erros mostram ("passo 3").
    """
    number = 0
    for top, step in enumerate(action.steps):
        number += 1
        yield top, number, step
        if isinstance(step, CheckStep):
            for leaf in (*step.on_pass, *step.on_fail):
                number += 1
                yield top, number, leaf


def _one(action: Action, where: str, known: Known) -> list[tuple[int | None, str]]:
    found: list[tuple[int | None, str]] = []
    if action.role == "host" and action.llm:
        found.append(
            (
                None,
                f"{where}: ação do anfitrião não pode ser proposta pelo mestre de IA; desmarque uma das duas",
            )
        )
    for top, number, step in walk_steps(action):
        errors: list[str] = []
        _step(step, action, f"{where}, passo {number}", known, errors)
        found += [(top, message) for message in errors]
    # a mesma falta citada duas vezes aparece uma
    return [item for position, item in enumerate(found) if item not in found[:position]]


def _step(step: Step | Leaf, action: Action, where: str, known: Known, errors: list[str]) -> None:
    cite = Citations(where, known, errors, owner="ação")
    if isinstance(step, CheckStep):
        if action.role == "host":
            errors.append(
                f"{where}: ação do anfitrião não tem personagem para o teste de habilidade"
            )
        cite.skill(step.skill)
        if step.difficulty not in known.difficulties:
            errors.append(f"{where}: dificuldade '{step.difficulty}' não existe")
    elif isinstance(step, MoveStep):
        if step.to_location_id is not None:
            cite.location(step.to_location_id)
        elif action.param != "location":
            errors.append(f"{where}: o grupo vai ao local escolhido, mas a ação não pede um local")
    elif isinstance(step, RevealFact):
        cite.fact(step.fact_id)
    elif isinstance(step, BeatEffect):
        cite.beat(step.beat_id)
    elif isinstance(step, _TARGETED):
        _targeted(step, action, where, cite, errors)


def _targeted(
    step: ChangeResource | SetResource | DamageEffect | HealEffect | ChangeDisposition | ItemEffect,
    action: Action,
    where: str,
    cite: Citations,
    errors: list[str],
) -> None:
    if isinstance(step, (ChangeResource, SetResource)):
        cite.resource(step.resource)
    cite.npc(step.npc_id)
    if step.target == "actor" and action.role == "host":
        errors.append(f"{where}: ação do anfitrião não tem “quem usa”; escolha outro alvo")
    elif step.target == "param":
        if action.param is None:
            errors.append(f"{where}: age no alvo escolhido, mas a ação não pede alvo")
        elif action.param == "location":
            errors.append(f"{where}: um local não é alvo de efeito; escolha outro alvo")
        else:
            errors += holder_errors(step, where, action.param)
    else:
        errors += holder_errors(step, where, _HOLDER.get(step.target, ""))


_HOLDER = {"each_character": "character", "npc": "npc", "npcs_here": "npc"}
