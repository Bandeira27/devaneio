"""Os recursos que valem numa partida: os do sistema de regras seguidos dos da campanha."""

from __future__ import annotations

from devaneio.schema import Campaign, Resource

from .schema import RuleSystem


def declared_resources(rules: RuleSystem, campaign: Campaign) -> list[Resource]:
    """Sistema primeiro, depois campanha; a carga garante que os ids não se repetem."""
    return [*rules.resources, *campaign.resources]
