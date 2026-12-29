"""Validador de autoria: o que passa na validação mas quase certamente é engano do autor.

A validação (carga da campanha, do sistema e do pacote) recusa o que está quebrado. Aqui ficam os
achados em português que cruzam campanha, sistema e pacote: ``erro`` impede a campanha de funcionar
como o autor espera; ``aviso`` é um risco que ele pode aceitar de olhos abertos.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any, Literal, get_args

from pydantic import ValidationError

from devaneio.narration import NarrationPack, lint_pack
from devaneio.rules import Issue, ItemRef, RuleSystem, campaign_issues
from devaneio.schema import (
    AtLocation,
    Beat,
    BeatActive,
    BeatDone,
    BeatEffect,
    BeatFailed,
    Campaign,
    CampaignIntegrityError,
    CheckPassed,
    Condition,
    NpcDown,
    NpcHostile,
    OnBeat,
    ResourceAtLeast,
    ResourceAtMost,
    Rule,
    RuleCondition,
    RuleNot,
    RuleResourceAtLeast,
    RuleResourceAtMost,
    Step,
    condition_lists,
    load_campaign,
    walk_conditions,
    walk_effects,
)

from .content import load_pack_for, load_rules_for
from .errors import GameError
from .subjects import subjects_of


@dataclass(frozen=True)
class Finding:
    """Um achado da conferência de autoria: um erro ou um aviso, em português."""

    level: Literal["erro", "aviso"]
    text: str
    about: tuple[ItemRef, ...] = ()

    def __str__(self) -> str:
        return f"{self.level}: {self.text}"


def check_content(campaign: Campaign, rules: RuleSystem, pack: NarrationPack) -> list[Finding]:
    """Confere a campanha, o sistema de regras e a narração entre si; devolve os achados."""
    findings: list[Finding] = []
    skill_ids = {s.id for s in rules.skills}
    start = {n.id: n.location_id for n in campaign.npcs}

    npc_names = {n.id: n.name for n in campaign.npcs}
    place_names = {x.id: x.name for x in campaign.locations}

    def conditions_of(
        where: str, conditions: Sequence[Condition], speaker: str | None = None
    ) -> None:
        # Só o local obrigatório (lista de cima ou dentro de ``all``) prende o gatilho a ele.
        pinned = {
            v.condition.location_id
            for v in walk_conditions(conditions)
            if v.required and isinstance(v.condition, AtLocation)
        }
        for visit in walk_conditions(conditions):
            cond = visit.condition
            if isinstance(cond, CheckPassed) and cond.skill_id not in skill_ids:
                findings.append(
                    Finding(
                        "erro",
                        f"{where}: a habilidade '{cond.skill_id}' não existe no sistema "
                        f"'{rules.id}'; a condição nunca vale",
                    )
                )
            # Decisão 8, estendida: só o gatilho obrigatório (fora de ``not`` e de ``any``) avisa. Num
            # ramo de ``any`` o local que prende pode estar no mesmo ramo; melhor calar que avisar errado.
            elif visit.required and (npc_id := _watched_npc(cond)) is not None:
                where_npc = start.get(npc_id)
                # Só se conversa com quem está presente: do próprio NPC, o assunto não conta nada de longe.
                if npc_id != speaker and where_npc not in (None, *pinned):
                    findings.append(
                        Finding(
                            "aviso",
                            _out_of_sight_text(
                                where,
                                cond,
                                npc_names.get(npc_id, npc_id),
                                place_names.get(where_npc, where_npc) if where_npc else None,
                            ),
                        )
                    )

    for found in condition_lists(campaign):
        conditions_of(found.label or found.where, found.conditions, found.npc_id)

    findings += _early_beat_findings(campaign)
    findings += _kit_findings(campaign, rules)
    findings += [Finding("aviso", f"narração '{pack.id}': {w}") for w in lint_pack(pack)]
    return findings


_BEAT_VERBS = {"activate_beat": "ativa", "complete_beat": "conclui", "fail_beat": "faz falhar"}


def _early_beat_findings(campaign: Campaign) -> list[Finding]:
    """Avisa da regra que mexe num marco sem esperar o que ele exige: o efeito pode ser pulado.

    O motor só conclui ou faz falhar um marco ativo, e só ativa um com os exigidos concluídos; um efeito que
    vem antes é pulado e a regra não dispara de novo para o mesmo evento. Só uma condição sobre o ponto de um
    marco (``_done_by``) que valha sempre (fora de ``any`` e de ``not``) garante a espera. A regra que dispara no
    próprio marco não avisa.
    """
    beats = {b.id: b for b in campaign.beats}
    found: list[Finding] = []
    for rule in campaign.rules:
        waited = {
            done
            for v in walk_conditions(rule.when)
            if v.required
            for done in _done_by(v.condition, beats)
        }
        for path, _, _, effect in walk_effects(rule):
            beat = beats.get(effect.beat_id) if isinstance(effect, BeatEffect) else None
            if beat is None:
                continue
            if isinstance(rule.on, OnBeat) and rule.on.beat_id == beat.id:
                continue
            other = path.startswith("otherwise")
            sure = _sure_in_otherwise(rule, beats) if other else waited
            missing = [beats[r].title for r in beat.requires if r not in sure and r in beats]
            if not missing:
                continue
            names = " e ".join(f"“{title}”" for title in missing)
            way_out = (
                f"O “senão” roda quando as condições não valem: ponha o efeito no “então” de uma regra com a "
                f"condição “Um marco estiver concluído” para {names}."
                if other
                else f"Acrescente à regra a condição “Um marco estiver concluído” para {names}."
            )
            finding = Finding(
                "aviso",
                f"regra '{rule.id}': {_BEAT_VERBS[effect.effect]} o marco “{beat.title}”, que só "
                f"fica ativo depois de {names}; se ela disparar antes, o efeito é pulado e nada o "
                f"refará. {way_out}",
            )
            if finding not in found:  # o mesmo efeito nos dois ramos de um teste é um aviso só
                found.append(finding)
    return found


def _done_by(condition: Condition | RuleCondition, beats: Mapping[str, Beat]) -> set[str]:
    """Os marcos concluídos com certeza quando a condição vale: o dela e, de um que já começou, os exigidos."""
    if isinstance(condition, BeatDone):
        return {condition.beat_id}
    if isinstance(condition, (BeatActive, BeatFailed)) and condition.beat_id in beats:
        return set(beats[condition.beat_id].requires)
    return set()


def _sure_in_otherwise(rule: Rule, beats: Mapping[str, Beat]) -> set[str]:
    """Os marcos que o "senão" sabe concluídos: só os de uma condição única, negada."""
    only = rule.when[0] if len(rule.when) == 1 else None
    return _done_by(only.condition, beats) if isinstance(only, RuleNot) else set()


def _kit_findings(campaign: Campaign, rules: RuleSystem) -> list[Finding]:
    """Avisa do item do kit que tem o nome de uma arma, mas não o id: só o id a faz valer ao atacar."""
    weapon_ids = {w.id for w in rules.weapons}
    by_name = {w.name.casefold(): w.id for w in rules.weapons}
    found: list[Finding] = []
    for item in campaign.starting_kit:
        weapon_id = by_name.get(item.casefold())
        if weapon_id is not None and item not in weapon_ids:
            found.append(
                Finding(
                    "aviso",
                    f"kit inicial: '{item}' parece a arma '{weapon_id}', mas só o id vale; "
                    f"escreva '{weapon_id}' para o personagem poder atacar com ela",
                )
            )
    return found


def _watched_npc(condition: Condition | RuleCondition) -> str | None:
    """O NPC cuja mudança dispara a condição: a queda, o humor ou um recurso dele."""
    if isinstance(condition, (NpcDown, NpcHostile)):
        return condition.npc_id
    resource_kinds = (ResourceAtLeast, ResourceAtMost, RuleResourceAtLeast, RuleResourceAtMost)
    if isinstance(condition, resource_kinds) and condition.who == "npc":
        return condition.npc_id
    return None


def _out_of_sight_text(
    where: str, condition: Condition | RuleCondition, npc: str, location: str | None
) -> str:
    """O aviso de gatilho sobre um NPC que pode mudar longe do grupo (``npc`` e ``location`` são os nomes)."""
    if isinstance(condition, NpcDown):
        return (
            f"{where}: depende da queda de {npc} sem exigir que o grupo esteja em "
            f"{location}; se ele cair longe do grupo, o evento revela o nome dele"
        )
    if isinstance(condition, NpcHostile):
        return (
            f"{where}: olha se {npc} está hostil sem exigir que o grupo esteja em {location}; "
            "se ele mudar de humor longe do grupo, o marco ou o fato conta isso a todos"
        )
    return (
        f"{where}: olha um recurso de {npc} sem exigir que o grupo esteja em {location}; "
        "se o valor mudar longe do grupo, o marco ou o fato conta isso a todos"
    )


@dataclass(frozen=True)
class CampaignCheck:
    """O resultado de conferir uma campanha ainda não gravada.

    ``errors`` são ``Issue`` (caminho do campo, frase e o que o editor precisa para achá-las); só com ``errors`` vazio há ``campaign`` e ``rules``.
    ``findings`` são os achados de autoria. ``parsed`` e ``system`` são a campanha e o sistema lidos mesmo com
    erros de integridade (a estrutura e o sistema valem): servem para o editor dizer as regras em frases enquanto
    o autor ainda as acerta, nunca para jogar.
    """

    errors: list[Issue]
    findings: list[Finding]
    campaign: Campaign | None = None
    rules: RuleSystem | None = None
    parsed: Campaign | None = None
    system: RuleSystem | None = None


def check_campaign_data(data: Any, campaign_dir: Path) -> CampaignCheck:
    """Confere uma campanha (JSON cru) como o jogo a conferiria ao carregar, com tudo em português.

    Estrutura (Pydantic), integridade, o sistema e a narração que ela cita (procurados ao lado de
    ``campaign_dir``) e, por fim, os achados de autoria. Nunca levanta por causa do conteúdo.
    """
    try:
        campaign = load_campaign(data)
    except ValidationError as exc:
        return CampaignCheck([Issue(p, m) for p, m in explain_validation_error(exc)], [])
    except CampaignIntegrityError as exc:
        # A estrutura vale (a integridade só é conferida depois dela): lê-la dá os itens de cada erro.
        read = _read_structure(data)
        return CampaignCheck([_about(Issue("", m), read) for m in exc.errors], [])
    try:
        rules = load_rules_for(campaign, campaign_dir)
        pack = load_pack_for(campaign, campaign_dir)
    except GameError as exc:
        return CampaignCheck([Issue("", str(exc))], [])
    errors = [_about(issue, campaign) for issue in campaign_issues(campaign, rules)]
    findings = [
        replace(f, about=subjects_of(f.text, campaign))
        for f in check_content(campaign, rules, pack)
    ]
    if errors:
        return CampaignCheck(errors, findings, parsed=campaign, system=rules)
    return CampaignCheck([], findings, campaign, rules, parsed=campaign, system=rules)


def _read_structure(data: Any) -> Campaign:
    """A campanha lida só pela estrutura, sem conferir a integridade."""
    if isinstance(data, (str, bytes, bytearray)):
        return Campaign.model_validate_json(data)
    return Campaign.model_validate(data)


def _about(issue: Issue, campaign: Campaign) -> Issue:
    return replace(issue, about=subjects_of(issue.message, campaign))


# Os nomes das variantes de ``Condition``: o Pydantic os põe no caminho do erro, e o autor não os vê.
_CONDITION_KINDS = frozenset(
    get_args(model.model_fields["kind"].annotation)[0] for model in get_args(get_args(Condition)[0])
)


# O mesmo para os efeitos de regra e os passos de ação (que são os mesmos efeitos, mais o teste e o movimento).
_EFFECT_KINDS = frozenset(
    kind
    for model in get_args(get_args(Step)[0])
    for kind in get_args(model.model_fields["effect"].annotation)
)


def explain_validation_error(error: ValidationError) -> list[tuple[str, str]]:
    """Os erros de estrutura do Pydantic em português: ``(caminho, mensagem)``.

    O caminho é o do campo (``locations.2.connections.0``), sem o nome da variante de uma condição. O campo
    citado na frase é o último nome do caminho; num item de lista, ``item N de <lista>``.
    """
    out: list[tuple[str, str]] = []
    for item in error.errors():
        loc = _clean_loc(item["loc"])
        if item["type"] == "recursion_depth_exceeded":
            loc = loc[
                :4
            ]  # até a condição da lista de cima (``beats.0.activate_when.0``), não centenas de níveis
        out.append((".".join(str(p) for p in loc), _explain(item, _field_name(loc))))
    return out


def _clean_loc(loc: tuple[int | str, ...]) -> list[int | str]:
    """O caminho sem o nome da variante de condição ou de efeito que o Pydantic põe antes do campo.

    A variante vem depois do índice na lista (``activate_when.0.at_location``) ou, dentro de um
    ``not``, depois de ``condition`` (``0.not.condition.at_location``).
    """
    return [
        part
        for index, part in enumerate(loc)
        if not (
            isinstance(part, str)
            and index > 0
            and (
                (part in _CONDITION_KINDS and loc[index - 1] == "condition")
                or (part in _CONDITION_KINDS | _EFFECT_KINDS and isinstance(loc[index - 1], int))
            )
        )
    ]


def _field_name(loc: list[int | str]) -> str:
    """Como a frase chama o campo: o nome, ou ``item N de <lista>`` quando o erro é num item de lista."""
    if not loc:
        return "a campanha"
    last = loc[-1]
    if isinstance(last, int):
        names = [p for p in loc if isinstance(p, str)]
        return f"item {last + 1} de '{names[-1]}'" if names else f"item {last + 1}"
    return f"'{last}'"


def _explain(item: Any, field: str) -> str:
    kind = item["type"]
    ctx = item.get("ctx") or {}
    if kind == "missing":
        return f"falta preencher {field}"
    if kind == "extra_forbidden":
        return f"{field} não é um campo conhecido"
    if kind == "string_pattern_mismatch" and str(ctx.get("pattern", "")).startswith("^[A-Z]"):
        return (
            f"{field} só pode ter letras maiúsculas sem acento, números e '_', começando por letra"
        )
    if kind == "string_pattern_mismatch":
        return (
            f"{field} só pode ter letras minúsculas sem acento, números, '-' e '_', "
            "começando por letra ou número"
        )
    if kind == "string_type":
        return f"{field} precisa ser um texto"
    if kind in {"int_type", "int_parsing", "int_from_float"}:
        return f"{field} precisa ser um número inteiro"
    if kind == "list_type":
        return f"{field} precisa ser uma lista"
    if kind in {"dict_type", "model_type", "model_attributes_type"}:
        return f"{field} precisa ser um bloco de campos"
    if kind == "greater_than_equal":
        return f"{field} precisa ser pelo menos {ctx.get('ge')}"
    if kind == "literal_error":
        return f"{field} tem um valor que não é aceito"
    if kind in {"union_tag_invalid", "union_tag_not_found"}:
        if "effect" not in str(ctx.get("discriminator")):
            return f"{field}: tipo de condição desconhecido"
        if ctx.get("tag") == "check":
            return f"{field}: um teste não cabe dentro de outro"
        return f"{field}: tipo de efeito que não cabe aqui"
    if kind == "too_short":
        return f"{field} precisa de ao menos {ctx.get('min_length')} item"
    if kind == "recursion_depth_exceeded":
        return "condições aninhadas demais"
    if kind == "value_error":  # as checagens dos modelos já falam português
        return f"{field}: {item['msg'].removeprefix('Value error, ')}"
    return f"{field} não está certo ({item['msg']})"
