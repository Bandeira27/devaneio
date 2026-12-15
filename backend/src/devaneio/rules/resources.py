"""O que vale numa partida somando sistema e campanha: os recursos, as regras e as ações, sistema primeiro."""

from __future__ import annotations

from devaneio.schema import Action, Campaign, Resource, Rule

from .schema import RuleSystem


def declared_resources(rules: RuleSystem, campaign: Campaign) -> list[Resource]:
    """Sistema primeiro, depois campanha; a carga garante que os ids não se repetem."""
    return [*rules.resources, *campaign.resources]


def all_rules(rules: RuleSystem, campaign: Campaign) -> list[Rule]:
    """As regras da partida na ordem de avaliação: as do sistema, depois as da campanha."""
    return [*rules.rules, *campaign.rules]


def all_actions(rules: RuleSystem, campaign: Campaign) -> list[Action]:
    """As ações próprias da partida: as do sistema, depois as da campanha."""
    return [*rules.actions, *campaign.actions]
