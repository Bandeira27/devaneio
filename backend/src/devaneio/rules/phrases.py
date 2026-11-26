"""Regras e condições em português, a partir da mesma estrutura que o motor lê.

"Quando o grupo for para Ruínas, se algum personagem tiver Estresse de pelo menos 5, cada personagem
ganha 1 de Estresse." Uma função só por peça (fórmula, condição, gatilho, efeito, regra), usada pela
prévia do editor, pelo copiloto e pelo mestre de IA com segredos. Mora em ``rules`` (e não em ``game``,
como o desenho dizia) porque o ``llm``, que monta esses contextos, não pode importar ``game``. Os ids viram nomes da campanha e do
sistema; o que não se acha fica com o id, para a frase nunca esconder um erro. Quem o evento afeta
(o ``actor``) é "essa pessoa": todo gatilho que tem actor começa por "alguém".

Pura e sem estado: não lê partida nenhuma, só o conteúdo.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from devaneio.schema import (
    AllOf,
    AnyOf,
    AtLocation,
    BeatDone,
    BeatEffect,
    Campaign,
    ChangeDisposition,
    ChangeResource,
    CheckPassed,
    Condition,
    DamageEffect,
    Effect,
    HealEffect,
    ItemEffect,
    Not,
    NpcDown,
    OnBeat,
    OnCheck,
    OnDamage,
    OnHeal,
    OnItem,
    OnMove,
    OnResourceChanged,
    OnReveal,
    OnTurnEnd,
    ResourceAtLeast,
    ResourceAtMost,
    RevealFact,
    Rule,
    RuleAllOf,
    RuleAnyOf,
    RuleCondition,
    RuleNot,
    RuleResourceAtLeast,
    RuleResourceAtMost,
    SetResource,
    Trigger,
    TurnAtLeast,
)

from .expression import (
    Attr,
    BinOp,
    Call,
    Compare,
    Dice,
    ExpressionError,
    If,
    Neg,
    Node,
    Num,
    parse,
)
from .resources import declared_resources
from .schema import RuleSystem

_COMPARE = {"<": "<", "<=": "≤", ">": ">", ">=": "≥", "==": "="}
_PRECEDENCE = {"+": 1, "-": 1, "*": 2, "/": 2}
# Sinal de menos (U+2212) e de vezes (U+00D7) de verdade: o leitor de tela os lê como "menos" e "vezes".
_MINUS, _TIMES = "\u2212", "\u00d7"
_SYMBOL = {"+": "+", "-": _MINUS, "*": _TIMES, "/": "/"}
_FACT_CUT = 60


@dataclass(frozen=True)
class Phrases:
    """Os nomes que as frases usam no lugar dos ids, de uma campanha e do sistema dela."""

    campaign: Campaign
    rules: RuleSystem

    # --- regra --------------------------------------------------------------------------

    def rule(self, rule: Rule) -> str:
        """A regra inteira numa frase: quando, se, então."""
        when = f", se {self.conditions(rule.when)}" if rule.when else ""
        return _sentence(
            f"{self.trigger(rule.on)}{when}, {_join([self.effect(e) for e in rule.do])}"
        )

    # --- gatilho ------------------------------------------------------------------------

    def trigger(self, trigger: Trigger) -> str:
        """O "quando" de uma regra."""
        if isinstance(trigger, OnMove):
            to, away = trigger.to_location_id, trigger.from_location_id
            if to and away:
                return f"Quando o grupo sair de {self._location(away)} para {self._location(to)}"
            if to:
                return f"Quando o grupo for para {self._location(to)}"
            if away:
                return f"Quando o grupo sair de {self._location(away)}"
            return "Quando o grupo mudar de local"
        if isinstance(trigger, OnCheck):
            skill = f" de {self._skill(trigger.skill_id)}" if trigger.skill_id else ""
            result = {True: " e passar", False: " e falhar", None: ""}[trigger.passed]
            return f"Quando alguém fizer um teste{skill}{result}"
        if isinstance(trigger, OnDamage):
            return "Quando alguém sofrer dano"
        if isinstance(trigger, OnHeal):
            return "Quando alguém for curado"
        if isinstance(trigger, OnResourceChanged):
            what = self._resource(trigger.resource) if trigger.resource else "um recurso"
            verb = {"up": "subir", "down": "descer", None: "mudar"}[trigger.direction]
            return f"Quando {what} de alguém {verb}"
        if isinstance(trigger, OnTurnEnd):
            return "Ao fim de cada turno"
        if isinstance(trigger, OnBeat):
            verb = {
                "beat_activated": "for ativado",
                "beat_done": "for concluído",
                "beat_failed": "falhar",
            }[trigger.event]
            beat = f"o marco {self._beat(trigger.beat_id)}" if trigger.beat_id else "um marco"
            return f"Quando {beat} {verb}"
        if isinstance(trigger, OnReveal):
            fact = f"o fato {self._fact(trigger.fact_id)}" if trigger.fact_id else "um fato"
            return f"Quando {fact} for revelado"
        if isinstance(trigger, OnItem):
            verb = "ganhar" if trigger.event == "item_gained" else "perder"
            item = self._item(trigger.item) if trigger.item else "um item"
            return f"Quando alguém {verb} {item}"
        raise ValueError(f"gatilho sem frase: {trigger!r}")  # um teste garante que todos têm

    # --- condições ----------------------------------------------------------------------

    def conditions(self, conditions: Sequence[Condition | RuleCondition]) -> str:
        """Uma lista de condições (todas precisam valer), ligadas por "e"."""
        return _join([self.condition(c) for c in conditions])

    def condition(self, condition: Condition | RuleCondition, *, negated: bool = False) -> str:
        """Uma condição no futuro do subjuntivo, para ler depois de "se" ou "quando".

        "o grupo estiver em Vila"; negada, o "não" vai no verbo ("o grupo não estiver em Vila").
        """
        if isinstance(condition, (Not, RuleNot)):
            return self.condition(condition.condition, negated=not negated)
        if isinstance(condition, (AnyOf, RuleAnyOf)):
            head = "nenhuma destas valer" if negated else "ao menos uma destas valer"
            return f"{head}: " + "; ".join(self.condition(c) for c in condition.of)
        if isinstance(condition, (AllOf, RuleAllOf)):
            head = "nem todas estas valerem" if negated else "todas estas valerem"
            return f"{head}: " + "; ".join(self.condition(c) for c in condition.of)
        subject, verb, rest = self._clause(condition)
        no = "não " if negated else ""
        return " ".join(part for part in (subject, f"{no}{verb}", rest) if part)

    def _clause(self, condition: Condition | RuleCondition) -> tuple[str, str, str]:
        """Sujeito, verbo e o resto de uma condição simples."""
        if isinstance(condition, AtLocation):
            return "o grupo", "estiver", f"em {self._location(condition.location_id)}"
        if isinstance(condition, NpcDown):
            return self._npc(condition.npc_id), "tiver", "caído"
        if isinstance(condition, BeatDone):
            return f"o marco {self._beat(condition.beat_id)}", "estiver", "concluído"
        if isinstance(condition, TurnAtLeast):
            return "", "for", f"o turno {condition.turn} ou depois"
        if isinstance(condition, CheckPassed):
            where = f" em {self._location(condition.location_id)}" if condition.location_id else ""
            return (
                "algum personagem",
                "tiver",
                f"passado num teste de {self._skill(condition.skill_id)}{where}",
            )
        if isinstance(
            condition, (ResourceAtLeast, ResourceAtMost, RuleResourceAtLeast, RuleResourceAtMost)
        ):
            bound = (
                "pelo menos"
                if isinstance(condition, (ResourceAtLeast, RuleResourceAtLeast))
                else "no máximo"
            )
            holder, verb = self._holder(condition.who, condition.npc_id)
            return (
                holder,
                verb,
                f"{self._resource(condition.resource)} de {bound} {condition.value}",
            )
        raise ValueError(f"condição sem frase: {condition!r}")

    # --- efeitos ------------------------------------------------------------------------

    def effect(self, effect: Effect) -> str:
        """Um efeito, no presente ("cada personagem ganha 1 de Estresse")."""
        if isinstance(effect, RevealFact):
            return f"o fato {self._fact(effect.fact_id)} é revelado"
        if isinstance(effect, BeatEffect):
            verb = {
                "activate_beat": "é ativado",
                "complete_beat": "é concluído",
                "fail_beat": "falha",
            }[effect.effect]
            return f"o marco {self._beat(effect.beat_id)} {verb}"
        who = self._target(effect.target, effect.npc_id)
        if isinstance(effect, ChangeResource):
            return self._change(who, self._resource(effect.resource), effect.by, "ganha", "perde")
        if isinstance(effect, SetResource):
            return f"{self._resource(effect.resource)} {_of(who)} passa a {self.formula(effect.to, inline=True)}"
        if isinstance(effect, DamageEffect):
            return f"{who} sofre {self.formula(effect.amount, inline=True)} de dano"
        if isinstance(effect, HealEffect):
            return f"{who} recupera {self.formula(effect.amount, inline=True)} de vida"
        if isinstance(effect, ChangeDisposition):
            step = _constant(effect.by)
            if step is not None:
                way = "melhora" if step > 0 else "piora"
                return f"o humor de {who} com o grupo {way} em {abs(step)}"
            return f"o humor de {who} com o grupo muda em {self.formula(effect.by, inline=True)}"
        if isinstance(effect, ItemEffect):
            verb = "recebe" if effect.effect == "give_item" else "perde"
            return f"{who} {verb} {self._item(effect.item)}"
        raise ValueError(f"efeito sem frase: {effect!r}")

    def _change(self, who: str, resource: str, by: str, gain: str, lose: str) -> str:
        step = _constant(by)
        if step is not None:
            return f"{who} {gain if step > 0 else lose} {abs(step)} de {resource}"
        return f"{resource} {_of(who)} muda em {self.formula(by, inline=True)}"

    # --- fórmulas -----------------------------------------------------------------------

    def formula(self, text: str, *, inline: bool = False) -> str:
        """A fórmula com nomes no lugar dos ids e as palavras em português; inválida fica como está.

        ``inline`` é para a fórmula no meio de uma frase: um ``se`` ou uma função vão entre parênteses.
        """
        try:
            return self._node(parse(text), parent=1 if inline else 0)
        except ExpressionError:
            return text

    def _node(self, node: Node, parent: int = 0, right: bool = False) -> str:
        if isinstance(node, Num):
            return str(node.value)
        if isinstance(node, Dice):
            return f"{node.count}d{node.sides}"
        if isinstance(node, Attr):
            return self._name(node.name)
        if isinstance(node, Neg):
            return f"{_MINUS}{self._node(node.operand, 3)}"
        if isinstance(node, BinOp):
            level = _PRECEDENCE[node.op]
            text = f"{self._node(node.left, level)} {_SYMBOL[node.op]} {self._node(node.right, level, right=True)}"
            tight = parent > level or (parent == level and right)
            return f"({text})" if tight else text
        if isinstance(node, Call):
            args = [self._node(a) for a in node.args]
            if node.func == "clamp":
                text = f"{args[0]} presa entre {args[1]} e {args[2]}"
            else:
                which = "o menor" if node.func == "min" else "o maior"
                text = f"{which} entre {_join(args)}"
            return f"({text})" if parent else text
        if isinstance(node, If):
            text = f"se {self._compare(node.cond)}, então {self._node(node.then)}, senão {self._node(node.other)}"
            return f"({text})" if parent else text
        raise ValueError(f"fórmula sem frase: {node!r}")

    def _compare(self, compare: Compare) -> str:
        return f"{self._node(compare.left)} {_COMPARE[compare.op]} {self._node(compare.right)}"

    # --- nomes --------------------------------------------------------------------------

    def _name(self, ident: str) -> str:
        found = {a.id: a.name for a in self.rules.attributes} | {
            r.id: r.name for r in declared_resources(self.rules, self.campaign)
        }
        return found.get(ident, ident)

    def _resource(self, resource_id: str | None) -> str:
        return self._name(resource_id or "")

    def _location(self, location_id: str | None) -> str:
        found = next((x for x in self.campaign.locations if x.id == location_id), None)
        return found.name if found else str(location_id)

    def _npc(self, npc_id: str | None) -> str:
        found = next((x for x in self.campaign.npcs if x.id == npc_id), None)
        return found.name if found else str(npc_id)

    def _beat(self, beat_id: str | None) -> str:
        found = next((x for x in self.campaign.beats if x.id == beat_id), None)
        return f"«{found.title}»" if found else f"«{beat_id}»"

    def _fact(self, fact_id: str | None) -> str:
        found = next((x for x in self.campaign.facts if x.id == fact_id), None)
        if found is None:
            return f"«{fact_id}»"
        text = found.text if len(found.text) <= _FACT_CUT else found.text[: _FACT_CUT - 1] + "…"
        return f"«{text}»"

    def _skill(self, skill_id: str | None) -> str:
        found = next((x for x in self.rules.skills if x.id == skill_id), None)
        return found.name if found else str(skill_id)

    def _item(self, item: str) -> str:
        found = next((w for w in self.rules.weapons if w.id == item), None)
        return found.name if found else item

    def _holder(self, who: str, npc_id: str | None) -> tuple[str, str]:
        return {
            "any_character": ("algum personagem", "tiver"),
            "every_character": ("todos os personagens", "tiverem"),
            "actor": ("essa pessoa", "tiver"),
        }.get(who, (self._npc(npc_id), "tiver"))

    def _target(self, target: str, npc_id: str | None) -> str:
        return {
            "actor": "essa pessoa",
            "each_character": "cada personagem",
            "npcs_here": "cada NPC do local",
        }.get(target, self._npc(npc_id))


def _constant(text: str) -> int | None:
    """O valor de uma fórmula que é só um número (``1``, ``-5``), ou ``None``."""
    try:
        node = parse(text)
    except ExpressionError:
        return None
    if isinstance(node, Num):
        return node.value
    if isinstance(node, Neg) and isinstance(node.operand, Num):
        return -node.operand.value
    return None


def _of(who: str) -> str:
    """A preposição diante de quem: "dessa pessoa", "de cada personagem", "de Bram"."""
    return "dessa" + who[len("essa") :] if who.startswith("essa ") else f"de {who}"


def _join(parts: Sequence[str]) -> str:
    """Partes ligadas como em português: "a", "a e b", "a, b e c"."""
    if len(parts) <= 1:
        return "".join(parts)
    return ", ".join(parts[:-1]) + " e " + parts[-1]


def _sentence(text: str) -> str:
    return text[:1].upper() + text[1:] + "."
