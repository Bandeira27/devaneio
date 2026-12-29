"""Integridade de um sistema de regras e coerência do estado com ele."""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable, Iterator, Mapping
from importlib import resources
from typing import Any, NamedTuple, Protocol

from devaneio.schema import (
    Action,
    AttributeAtLeast,
    AttributeAtMost,
    Campaign,
    CheckStep,
    GameState,
    MoveStep,
    Npc,
    Resource,
    ResourceAtLeast,
    ResourceAtMost,
    Rule,
    RuleCheck,
    can_see,
    condition_lists,
    effect_formula,
    walk_conditions,
    walk_effects,
)

from .action_check import action_errors, action_issues, walk_steps
from .expression import ExpressionError, identifiers, parse
from .issue import Issue
from .resources import all_rules, declared_resources
from .rule_check import Known, World, rule_errors, rule_issues
from .rule_graph import Cycle, cycle_errors, cycle_issues, rule_cycles
from .schema import Attribute, RuleSystem


class RulesIntegrityError(ValueError):
    """Sistema estruturalmente válido, mas incoerente. ``errors`` tem a lista completa."""

    def __init__(self, errors: Iterable[str]) -> None:
        self.errors = list(errors)
        super().__init__(
            "Sistema de regras inconsistente:\n" + "\n".join(f"- {e}" for e in self.errors)
        )


def validate_rules(rules: RuleSystem) -> list[str]:
    """Lista vazia significa sistema coerente."""
    errors: list[str] = []
    errors += _duplicates("attributes", (x.id for x in rules.attributes))
    errors += _duplicates("difficulties", (x.id for x in rules.difficulties))
    errors += _duplicates("skills", (x.id for x in rules.skills))
    errors += _duplicates("weapons", (x.id for x in rules.weapons))
    errors += _duplicates("modifiers", (x.id for x in rules.modifiers))
    errors += _duplicates("resources", (x.id for x in rules.resources))

    attr_ids = {x.id for x in rules.attributes}
    budget = rules.attribute_budget
    lowest, highest = sum(x.min for x in rules.attributes), sum(x.max for x in rules.attributes)
    if budget is not None and not lowest <= budget <= highest:
        errors.append(
            f"attribute_budget ({budget}): só dá para gastar entre {lowest} e {highest} pontos nos atributos"
        )
    errors += _collisions("resources", (x.id for x in rules.resources), attr_ids, "um atributo")
    errors += _repeated_names(_named(rules.attributes, rules.resources))
    errors += _formula_errors(iter_formulas(rules), rules.attributes, rules.resources)
    errors += _duplicates("rules", (x.id for x in rules.rules))
    errors += rule_errors(rules.rules, "sistema", _known(rules, list(rules.resources), None))
    errors += cycle_errors(rules.rules, {r.id: r for r in rules.resources})
    errors += _duplicates("actions", (x.id for x in rules.actions))
    errors += action_errors(rules.actions, "sistema", _known(rules, list(rules.resources), None))

    skill_ids = {x.id for x in rules.skills}
    for weapon in rules.weapons:
        if weapon.skill not in skill_ids:
            errors.append(f"weapon '{weapon.id}': habilidade '{weapon.skill}' não existe")

    if rules.combat.attack_difficulty not in {x.id for x in rules.difficulties}:
        errors.append(f"combat.attack_difficulty '{rules.combat.attack_difficulty}' não existe")
    weapon_ids = {x.id for x in rules.weapons}
    if rules.combat.default_weapon is not None and rules.combat.default_weapon not in weapon_ids:
        errors.append(f"combat.default_weapon '{rules.combat.default_weapon}' não existe")
    return errors


def _condition_resources(campaign: Campaign) -> list[tuple[str, str]]:
    """``(onde, recurso)`` de cada condição de recurso da campanha, em qualquer nível."""
    return [
        (found.where, visit.condition.resource)
        for found in condition_lists(campaign)
        for visit in walk_conditions(found.conditions)
        if isinstance(visit.condition, (ResourceAtLeast, ResourceAtMost))
    ]


def _condition_resource_errors(campaign: Campaign, resources: dict[str, Resource]) -> list[str]:
    """Condição de recurso cita um que existe e que todos veem.

    Marco ativado e fato revelado chegam a todos: condição sobre recurso privado revelaria o valor.
    """
    errors: list[str] = []
    for where, resource_id in _condition_resources(campaign):
        resource = resources.get(resource_id)
        if resource is None:
            errors.append(f"{where}: recurso '{resource_id}' não existe")
        elif not can_see(resource, host=False, owner=False):
            errors.append(
                f"{where}: recurso '{resource_id}' nem todos veem; o marco ou o fato o revelaria"
            )
    return errors


def _condition_attribute_errors(campaign: Campaign, known: set[str]) -> list[str]:
    """Condição de marco, fato ou assunto só cita atributo que o sistema tem."""
    return [
        f"{found.where}: atributo '{visit.condition.attribute}' não existe"
        for found in condition_lists(campaign)
        for visit in walk_conditions(found.conditions)
        if isinstance(visit.condition, (AttributeAtLeast, AttributeAtMost))
        and visit.condition.attribute not in known
    ]


def iter_formulas(rules: RuleSystem, campaign: Campaign | None = None) -> Iterator[tuple[str, str]]:
    """As fórmulas do sistema, ou, com ``campaign``, as da campanha: ``(lugar, texto)``.

    O único percurso de fórmulas: quem confere identificadores, sintaxe ou sigilo passa por aqui, e
    campo de fórmula novo entra só neste lugar. O sistema é conferido sozinho na carga dele; a
    campanha, contra o sistema.
    """
    if campaign is not None:
        yield from _rule_formulas(campaign.rules, "campanha")
        yield from _action_formulas(campaign.actions, "campanha")
        return
    for skill in rules.skills:
        yield f"skill '{skill.id}'", skill.formula
    for weapon in rules.weapons:
        yield f"weapon '{weapon.id}'", weapon.damage
    yield "max_hp", rules.max_hp
    yield "rest.heal", rules.rest.heal
    yield from _rule_formulas(rules.rules, "sistema")
    yield from _action_formulas(rules.actions, "sistema")


def _rule_formulas(rules: Iterable[Rule], where: str) -> Iterator[tuple[str, str]]:
    for _, _, label, formula in _located_formulas(rules, where):
        yield label, formula


def _located_formulas(rules: Iterable[Rule], where: str) -> Iterator[tuple[int, str, str, str]]:
    """As fórmulas dos efeitos: ``(posição da regra, de 0; caminho do efeito nela; lugar; texto)``."""
    for position, rule in enumerate(rules):
        for path, number, _, effect in walk_effects(rule):
            formula = None if isinstance(effect, RuleCheck) else effect_formula(effect)
            if formula is not None:
                yield position, path, f"regra '{rule.id}' ({where}), efeito {number}", formula


def _action_formulas(actions: Iterable[Action], where: str) -> Iterator[tuple[str, str]]:
    for _, _, label, formula in _located_action_formulas(actions, where):
        yield label, formula


def _located_action_formulas(
    actions: Iterable[Action], where: str
) -> Iterator[tuple[int, int, str, str]]:
    """As fórmulas dos passos: ``(posição da ação, posição do passo de nível alto, lugar, texto)``, posições de 0."""
    for position, action in enumerate(actions):
        for top, number, step in walk_steps(action):
            formula = effect_formula(step) if not isinstance(step, (CheckStep, MoveStep)) else None
            if formula is not None:
                yield position, top, f"ação '{action.id}' ({where}), passo {number}", formula


def _formula_errors(
    formulas: Iterable[tuple[str, str]],
    attributes: Iterable[Attribute],
    resources: Iterable[Resource],
) -> list[str]:
    """Sintaxe, nomes que existem e sigilo de cada fórmula.

    O resultado de uma fórmula chega a todos (total do teste, dano, hp): recurso que nem todos
    veem se revelaria pela conta.
    """
    resource_list = list(resources)
    known = {a.id for a in attributes} | {r.id for r in resource_list}
    private = {r.id for r in resource_list if not can_see(r, host=False, owner=False)}
    errors: list[str] = []
    for where, formula in formulas:
        try:
            names = identifiers(parse(formula))
        except ExpressionError as exc:
            errors.append(f"{where}: fórmula inválida: {exc}")
            continue
        for name in sorted(names - known):
            errors.append(f"{where}: fórmula usa '{name}', que não é atributo nem recurso")
        for name in sorted(names & private):
            errors.append(
                f"{where}: fórmula usa '{name}', que nem todos veem; o resultado o revelaria"
            )
    return errors


def _known(rules: RuleSystem, resources: list[Resource], world: World | None) -> Known:
    return Known(
        skills=frozenset(s.id for s in rules.skills),
        difficulties=frozenset(d.id for d in rules.difficulties),
        attributes=frozenset(a.id for a in rules.attributes),
        resources={r.id: r for r in resources},
        world=world,
    )


def load_rules(data: Any) -> RuleSystem:
    """Valida estrutura (Pydantic) e integridade. ``data`` é JSON (str/bytes) ou dict."""
    if isinstance(data, (str, bytes, bytearray)):
        rules = RuleSystem.model_validate_json(data)
    else:
        rules = RuleSystem.model_validate(data)
    errors = validate_rules(rules)
    if errors:
        raise RulesIntegrityError(errors)
    return rules


def builtin_rules_json(rules_id: str) -> str:
    """Texto JSON de um sistema distribuído com o pacote (``rules/data/<id>.json``)."""
    resource = resources.files("devaneio.rules").joinpath(f"data/{rules_id}.json")
    if not resource.is_file():
        raise ValueError(f"sistema de regras '{rules_id}' não encontrado")
    return resource.read_text(encoding="utf-8")


def load_builtin_rules(rules_id: str = "default") -> RuleSystem:
    """Carrega e valida um sistema de regras embutido."""
    return load_rules(builtin_rules_json(rules_id))


def campaign_cycles(campaign: Campaign, rules: RuleSystem) -> list[Cycle]:
    """Os ciclos entre as regras da partida que envolvem alguma regra da campanha (os só do sistema são do sistema)."""
    return rule_cycles(
        all_rules(rules, campaign),
        {r.id: r for r in declared_resources(rules, campaign)},
        only=frozenset(x.id for x in campaign.rules),
    )


def validate_campaign_against_rules(campaign: Campaign, rules: RuleSystem) -> list[str]:
    """A campanha pede este sistema, e o que os NPCs e os recursos dela citam existe nele.

    Recurso da campanha não pode repetir o id de um atributo nem de um recurso do sistema.
    """
    return [issue.message for issue in campaign_issues(campaign, rules)]


def campaign_issues(campaign: Campaign, rules: RuleSystem) -> list[Issue]:
    """Os mesmos erros de ``validate_campaign_against_rules``, cada um com o que o editor precisa para achá-lo.

    O erro de uma regra leva ``rules.N`` e, se é de um efeito, o caminho dele (``rules.N.do.M`` ou, num ramo de teste,
    ``rules.N.do.M.on_fail.K``; posições de 0); os
    outros levam o caminho vazio ("a campanha toda"). Os de ciclo dizem que são e quais regras envolvem.
    """
    issues: list[Issue] = []
    errors: list[
        str
    ] = []  # os erros gerais, que ainda vêm como frase; ``flush`` os leva a ``issues``

    def flush() -> None:
        issues.extend(Issue("", message) for message in errors)
        errors.clear()

    if campaign.rules_id != rules.id:
        errors.append(
            f"campanha pede o sistema '{campaign.rules_id}', mas o sistema é '{rules.id}'"
        )
    declared = {a.id: a for a in rules.attributes}
    errors += _collisions(
        "resources", (x.id for x in campaign.resources), set(declared), "um atributo do sistema"
    )
    errors += _collisions(
        "resources",
        (x.id for x in campaign.resources),
        {x.id for x in rules.resources},
        "um recurso do sistema",
    )
    # Só os grupos com recurso da campanha: nome repetido só no sistema é erro de validate_rules.
    campaign_entries = set(_named((), campaign.resources))
    errors += _repeated_names(
        _named(rules.attributes, [*rules.resources, *campaign.resources]),
        only_with=campaign_entries,
    )
    resources = {r.id: r for r in declared_resources(rules, campaign)}
    errors += _condition_resource_errors(campaign, resources)
    errors += _condition_attribute_errors(campaign, {a.id for a in rules.attributes})
    errors += _duplicates("rules", (x.id for x in campaign.rules))
    errors += _collisions(
        "rules", (x.id for x in campaign.rules), {x.id for x in rules.rules}, "uma regra do sistema"
    )
    errors += _duplicates("actions", (x.id for x in campaign.actions))
    errors += _collisions(
        "actions",
        (x.id for x in campaign.actions),
        {x.id for x in rules.actions},
        "uma ação do sistema",
    )
    flush()
    index_of: dict[str, int] = {}
    for position, rule in enumerate(campaign.rules):
        index_of.setdefault(rule.id, position)
    for position, effect, label, formula in _located_formulas(campaign.rules, "campanha"):
        found = _formula_errors(
            [(label, formula)], rules.attributes, declared_resources(rules, campaign)
        )
        issues.extend(
            Issue(f"rules.{position}.{effect}", message, detail=message.removeprefix(f"{label}: "))
            for message in found
        )
    for position, step, label, formula in _located_action_formulas(campaign.actions, "campanha"):
        found = _formula_errors(
            [(label, formula)], rules.attributes, declared_resources(rules, campaign)
        )
        issues.extend(
            Issue(
                f"actions.{position}.steps.{step}",
                message,
                detail=message.removeprefix(f"{label}: "),
            )
            for message in found
        )
    world = World(
        locations=frozenset(x.id for x in campaign.locations),
        npcs=frozenset(x.id for x in campaign.npcs),
        beats=frozenset(x.id for x in campaign.beats),
        facts=frozenset(x.id for x in campaign.facts),
        topics={
            npc.id: {t.id: t.check is not None for t in npc.talk.topics}
            for npc in campaign.npcs
            if npc.talk is not None
        },
        names={
            **{npc.id: npc.name for npc in campaign.npcs},
            **{
                f"{npc.id}/{t.id}": t.label
                for npc in campaign.npcs
                if npc.talk is not None
                for t in npc.talk.topics
            },
        },
    )
    for issue in rule_issues(
        campaign.rules, "campanha", _known(rules, declared_resources(rules, campaign), world)
    ):
        path = f"rules.{index_of[issue.rule_id]}"
        place = f"regra '{issue.rule_id}' (campanha): "
        issues.append(
            Issue(
                path if issue.effect is None else f"{path}.{issue.effect}",
                issue.message,
                detail=issue.message.removeprefix(place),
            )
        )
    action_index = {action.id: position for position, action in enumerate(campaign.actions)}
    action_known = _known(rules, declared_resources(rules, campaign), world)
    for found_issue in action_issues(campaign.actions, "campanha", action_known):
        path = f"actions.{action_index[found_issue.action_id]}"
        place = f"ação '{found_issue.action_id}' (campanha)"
        message = found_issue.message
        issues.append(
            Issue(
                path if found_issue.step is None else f"{path}.steps.{found_issue.step}",
                message,
                detail=message.removeprefix(f"{place}: ").removeprefix(f"{place}, "),
            )
        )
    for cycle in cycle_issues(
        all_rules(rules, campaign),
        resources,
        only=frozenset(x.id for x in campaign.rules),
    ):
        path = f"rules.{index_of[cycle.rule_id]}" if cycle.rule_id in index_of else ""
        issues.append(Issue(path, cycle.message, kind=cycle.kind, rules=cycle.rules))
    weapon_ids = {w.id for w in rules.weapons}
    skill_ids = {s.id for s in rules.skills}
    difficulty_ids = {d.id for d in rules.difficulties}
    errors += [
        f"test_skills: habilidade '{skill}' não existe no sistema"
        for skill in campaign.test_skills
        if skill not in skill_ids
    ]
    for npc in campaign.npcs:
        errors += _topic_check_errors(npc, skill_ids, difficulty_ids)
        errors += _bounded_errors(
            f"npc '{npc.id}'", "atributo", npc.attributes, declared, partial=True
        )
        errors += _bounded_errors(
            f"npc '{npc.id}'", "recurso", npc.resources, resources, partial=True
        )
        if npc.weapon_id is not None and npc.weapon_id not in weapon_ids:
            errors.append(f"npc '{npc.id}': arma '{npc.weapon_id}' não existe no sistema")
        elif npc.weapon_id is None and rules.combat.default_weapon is None:
            errors.append(
                f"npc '{npc.id}' não tem arma e o sistema não define combat.default_weapon"
            )
    flush()
    return issues


def _topic_check_errors(npc: Npc, skills: set[str], difficulties: set[str]) -> list[str]:
    """O teste de cada tópico de conversa do NPC usa uma habilidade e uma dificuldade do sistema."""
    errors: list[str] = []
    for topic in npc.talk.topics if npc.talk else []:
        check = topic.check
        if check is None:
            continue
        where = f"npc '{npc.id}', tópico '{topic.id}'"
        if check.skill not in skills:
            errors.append(f"{where}: habilidade '{check.skill}' não existe no sistema")
        if check.difficulty not in difficulties:
            errors.append(f"{where}: dificuldade '{check.difficulty}' não existe no sistema")
    return errors


def validate_state_against_rules(
    state: GameState, rules: RuleSystem, campaign: Campaign
) -> list[str]:
    """Personagens e NPCs têm exatamente os atributos e recursos declarados, dentro dos limites."""
    errors: list[str] = []
    declared = {a.id: a for a in rules.attributes}
    resources = {r.id: r for r in declared_resources(rules, campaign)}
    for char_id, char in state.characters.items():
        errors += _bounded_errors(f"personagem '{char_id}'", "atributo", char.attributes, declared)
        errors += _bounded_errors(f"personagem '{char_id}'", "recurso", char.resources, resources)
    for npc_id, npc in state.npcs.items():
        errors += _bounded_errors(f"npc '{npc_id}'", "atributo", npc.attributes, declared)
        errors += _bounded_errors(f"npc '{npc_id}'", "recurso", npc.resources, resources)
    return errors


class _Bounded(Protocol):
    """Atributo ou recurso: o que tem limites e pode faltar ou sobrar numa ficha."""

    min: int
    max: int


def _bounded_errors(
    who: str,
    noun: str,
    values: dict[str, int],
    declared: Mapping[str, _Bounded],
    partial: bool = False,
) -> list[str]:
    errors: list[str] = []
    if not partial:
        for name in sorted(set(declared) - set(values)):
            errors.append(f"{who} não tem o {noun} '{name}'")
    for name in sorted(set(values) - set(declared)):
        errors.append(f"{who} tem {noun} '{name}', que não foi declarado")
    for name, value in values.items():
        item = declared.get(name)
        if item is not None and not item.min <= value <= item.max:
            errors.append(f"{who}: {name} = {value} fora de [{item.min}, {item.max}]")
    return errors


class _Named(NamedTuple):
    """Um atributo ou recurso para a conferência de nomes: como citá-lo, o id e o nome."""

    where: str
    id: str
    name: str


def _named(attributes: Iterable[Attribute], resources: Iterable[Resource]) -> list[_Named]:
    """Atributos e recursos prontos para a conferência de nomes repetidos."""
    return [
        *(_Named(f"atributo '{a.id}'", a.id, a.name) for a in attributes),
        *(_Named(f"recurso '{r.id}'", r.id, r.name) for r in resources),
    ]


def _repeated_names(entries: Iterable[_Named], only_with: set[_Named] | None = None) -> list[str]:
    """Quaisquer dois atributos ou recursos de ids diferentes com o mesmo nome (sem olhar maiúsculas e espaços).

    A ficha, a narração e o mestre de IA mostram o nome, não o id: dois iguais não se distinguem.
    Id repetido já tem a sua mensagem e não conta de novo aqui. ``only_with`` limita aos grupos
    que tenham ao menos uma dessas entradas.
    """
    groups: dict[str, list[_Named]] = {}
    for entry in entries:
        groups.setdefault(" ".join(entry.name.split()).casefold(), []).append(entry)
    return [
        f"nome '{group[0].name}' repetido em {', '.join(dict.fromkeys(e.where for e in group))}: "
        "a ficha e o mestre de IA não saberiam qual é qual"
        for group in groups.values()
        if len({e.id for e in group}) > 1 and (only_with is None or only_with.intersection(group))
    ]


def _collisions(collection: str, ids: Iterable[str], taken: set[str], what: str) -> list[str]:
    return [f"{collection}: id '{i}' é também {what}" for i in ids if i in taken]


def _duplicates(collection: str, ids: Iterable[str]) -> list[str]:
    counts = Counter(ids)
    return [f"{collection}: id duplicado '{i}' ({n} vezes)" for i, n in counts.items() if n > 1]


__all__ = [
    "RulesIntegrityError",
    "builtin_rules_json",
    "campaign_issues",
    "iter_formulas",
    "load_builtin_rules",
    "load_rules",
    "validate_campaign_against_rules",
    "validate_rules",
    "validate_state_against_rules",
]
