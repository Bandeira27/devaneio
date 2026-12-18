"""O sistema de regras como a API o entrega: atributos, recursos, habilidades, armas e combate."""

from __future__ import annotations

from collections.abc import Sequence

from devaneio.rules import RuleSystem, identifiers, parse
from devaneio.schema import (
    EVENTS_WITH_ACTOR,
    Id,
    Resource,
    SheetField,
    SheetKind,
    StrictModel,
    Visibility,
    text_limit,
)


class AttributeInfo(StrictModel):
    """Um atributo, com os limites e o valor padrão."""

    id: str
    name: str
    description: str
    min: int
    max: int
    default: int
    used_by: list[str]  # o que o atributo move: habilidades, dano de armas e a vida máxima


class ResourceInfo(StrictModel):
    """Um recurso: nome, limites e quem vê o valor (para a ficha saber o que mostrar)."""

    id: str
    name: str
    description: str
    min: int
    max: int
    visible_to: Visibility


class SheetFieldInfo(StrictModel):
    """Um campo da ficha que o jogador preenche: o que pedir, de que tipo e com que limite."""

    id: Id
    name: str
    description: str
    kind: SheetKind
    options: list[str]
    max_length: int | None  # o limite do texto, já com o teto do tipo; vazio numa escolha
    visible_to: Visibility


class SkillInfo(StrictModel):
    """Uma habilidade, com a fórmula."""

    id: Id
    name: str
    description: str
    formula: str


class DifficultyInfo(StrictModel):
    """Uma dificuldade e o valor que o teste precisa alcançar."""

    id: Id
    name: str
    value: int


class WeaponInfo(StrictModel):
    """Uma arma, com a habilidade e o dano."""

    id: Id
    name: str
    description: str
    skill: Id
    damage: str


class ModifierInfo(StrictModel):
    """Um modificador de teste e o quanto ele soma."""

    id: Id
    name: str
    value: int


class CombatInfo(StrictModel):
    """As regras de combate que mudam o que a tela oferece."""

    default_weapon: Id | None  # arma que ninguém precisa ter no inventário (os punhos)
    fallen_can_act: bool  # personagem com hp 0 ainda pode agir


class RulesView(StrictModel):
    """O sistema de regras como os jogadores precisam dele.

    O catálogo para montar as ações da tela e o formulário de personagem. Regra do sistema é
    dado público; ficam de fora só os campos que a tela não usa (``max_hp``, ``rest``,
    ``outcomes``, ``dispositions``). ``hostile_below`` é a exceção, só para o anfitrião (o Livro filtra os NPCs
    hostis com ele); o jogador recebe ``None``, porque a visão dele já traz quem é hostil. ``resources`` são os que quem pede pode ver em algum lugar:
    quem monta a visão escolhe (o recurso só do anfitrião não chega a jogador nem pelo nome).
    ``events_with_actor`` são os eventos de regra que afetam alguém ("essa pessoa"), para o editor só oferecer
    "essa pessoa" onde o servidor a aceita.
    """

    id: Id
    name: str
    description: str
    attributes: list[AttributeInfo]
    attribute_budget: int | None = (
        None  # soma exata dos atributos de um jogador novo; vazio não limita
    )
    resources: list[ResourceInfo]
    sheet: list[SheetFieldInfo]
    starting_kit: list[str]
    dice_animation: bool = True
    skills: list[SkillInfo]
    difficulties: list[DifficultyInfo]
    weapons: list[WeaponInfo]
    modifiers: list[ModifierInfo]
    combat: CombatInfo
    events_with_actor: list[str]
    hostile_below: int | None = None

    @classmethod
    def of(
        cls,
        rules: RuleSystem,
        resources: Sequence[Resource],
        sheet: Sequence[SheetField] = (),
        starting_kit: Sequence[str] = (),
        *,
        dice_animation: bool = True,
        test_skills: Sequence[str] = (),
        host: bool = False,
    ) -> RulesView:
        """A visão do sistema de regras, com os recursos e os campos da ficha que quem pede pode ver."""
        uses = _attribute_uses(rules)
        return cls(
            id=rules.id,
            name=rules.name,
            description=rules.description,
            attribute_budget=rules.attribute_budget,
            attributes=[
                AttributeInfo(
                    id=a.id,
                    name=a.name,
                    description=a.description,
                    min=a.min,
                    max=a.max,
                    default=a.default,
                    used_by=uses.get(a.id, []),
                )
                for a in rules.attributes
            ],
            resources=[
                ResourceInfo(
                    id=r.id,
                    name=r.name,
                    description=r.description,
                    min=r.min,
                    max=r.max,
                    visible_to=r.visible_to,
                )
                for r in resources
            ],
            sheet=[
                SheetFieldInfo(
                    id=f.id,
                    name=f.name,
                    description=f.description,
                    kind=f.kind,
                    options=f.options,
                    max_length=text_limit(f),
                    visible_to=f.visible_to,
                )
                for f in sheet
            ],
            starting_kit=list(starting_kit),
            dice_animation=dice_animation,
            skills=[
                SkillInfo(id=k.id, name=k.name, description=k.description, formula=k.formula)
                for k in rules.skills
                if not test_skills or k.id in test_skills
            ],
            difficulties=[
                DifficultyInfo(id=d.id, name=d.name, value=d.value) for d in rules.difficulties
            ],
            weapons=[
                WeaponInfo(
                    id=w.id,
                    name=w.name,
                    description=w.description,
                    skill=w.skill,
                    damage=w.damage,
                )
                for w in rules.weapons
            ],
            modifiers=[ModifierInfo(id=m.id, name=m.name, value=m.value) for m in rules.modifiers],
            combat=CombatInfo(
                default_weapon=rules.combat.default_weapon,
                fallen_can_act=rules.combat.fallen_can_act,
            ),
            events_with_actor=sorted(EVENTS_WITH_ACTOR),
            hostile_below=rules.dispositions.hostile_below if host else None,
        )


def _attribute_uses(rules: RuleSystem) -> dict[str, list[str]]:
    """Para cada atributo, o que ele move no sistema, na ordem das habilidades, das armas e da vida máxima."""
    uses: dict[str, list[str]] = {}

    def note(formula: str, label: str) -> None:
        for name in sorted(identifiers(parse(formula))):
            uses.setdefault(name, []).append(label)

    for skill in rules.skills:
        note(skill.formula, skill.name)
    for weapon in rules.weapons:
        note(weapon.damage, f"dano de {weapon.name}")
    note(rules.max_hp, "vida máxima")
    return uses
