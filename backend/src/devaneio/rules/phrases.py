"""Regras e condições em português, a partir da mesma estrutura que o motor lê.

"Quando o grupo for para Ruínas, se algum personagem tiver Estresse de pelo menos 5, cada personagem
ganha 1 de Estresse." Uma função só por peça (fórmula, condição, gatilho, efeito, regra), usada pela
prévia do editor, pelo copiloto e pelo mestre de IA com segredos (que o ``llm`` monta, por isso mora em
``rules``). Os ids viram nomes da campanha e do
sistema; o que não se acha fica com o id, para a frase nunca esconder um erro. Quem o evento afeta
(o ``actor``) é "essa pessoa": todo gatilho que tem actor começa por "alguém".

Pura e sem estado: não lê partida nenhuma, só o conteúdo.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from functools import cached_property

from devaneio.schema import (
    Action,
    AllOf,
    AnyOf,
    AtLocation,
    AttributeAtLeast,
    AttributeAtMost,
    BeatActive,
    BeatDone,
    BeatEffect,
    BeatFailed,
    Campaign,
    CarriesItem,
    ChangeDisposition,
    ChangeResource,
    CheckPassed,
    CheckStep,
    Condition,
    DamageEffect,
    Effect,
    FactRevealed,
    HealEffect,
    ItemEffect,
    MoveStep,
    Not,
    Npc,
    NpcDown,
    NpcHostile,
    OnBeat,
    OnCheck,
    OnDamage,
    OnHeal,
    OnItem,
    OnMove,
    OnResourceChanged,
    OnReveal,
    OnTalk,
    OnTurnEnd,
    ResourceAtLeast,
    ResourceAtMost,
    RevealFact,
    Rule,
    RuleAllOf,
    RuleAnyOf,
    RuleAttributeAtLeast,
    RuleAttributeAtMost,
    RuleCarriesItem,
    RuleCheck,
    RuleCondition,
    RuleNot,
    RuleResourceAtLeast,
    RuleResourceAtMost,
    RuleStep,
    SetResource,
    Step,
    Trigger,
    TurnAtLeast,
)
from devaneio.schema.action import Leaf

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
    identifiers,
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
# Negar uma condição com quantificador troca o sujeito, não o verbo: "algum personagem não tiver"
# diria outra coisa ("um deles não tem") que o motor ("nenhum tem").
_QUANTIFIED = {
    "algum personagem": "nenhum personagem",
    "todos os personagens": "nem todos os personagens",
}


@dataclass(frozen=True)
class Phrases:
    """Os nomes que as frases usam no lugar dos ids, de uma campanha e do sistema dela.

    ``fact_text`` diz se um fato aparece pelo texto (prévia e copiloto, só do anfitrião) ou como "um fato
    oculto" (o que vai ao mestre de IA: a fala dele chega a todos, e o fato pode ser de alguém fora de cena).
    """

    campaign: Campaign
    rules: RuleSystem
    fact_text: bool = True

    @cached_property
    def _names(self) -> dict[str, str]:
        """Atributos e recursos pelo id; calculado uma vez por ``Phrases``."""
        return {a.id: a.name for a in self.rules.attributes} | {
            r.id: r.name for r in declared_resources(self.rules, self.campaign)
        }

    # --- regra --------------------------------------------------------------------------

    def rule(self, rule: Rule) -> str:
        """A regra inteira numa frase: quando, se, então, senão."""
        # Dentro da regra, uma combinação vai sempre entre parênteses: o "então" vem logo depois.
        when = f", se {self.conditions(rule.when, grouped=True)}" if rule.when else ""
        text = (
            f"{self.trigger(rule.on)}{when}, {self._steps(rule.do, followed=bool(rule.otherwise))}"
        )
        if rule.otherwise:
            text += f"; senão, {self._steps(rule.otherwise)}"
        return _sentence(text)

    def _steps(self, steps: Sequence[RuleStep], *, followed: bool = False) -> str:
        """Os passos em ordem; ``followed`` diz que a frase continua depois deles."""
        last = len(steps) - 1
        return _join(
            [
                self._rule_check(step, closed=followed or i < last)
                if isinstance(step, RuleCheck)
                else self.effect(step)
                for i, step in enumerate(steps)
            ]
        )

    def _rule_check(self, step: RuleCheck, *, closed: bool) -> str:
        """O teste e os ramos dele; ``closed`` os põe entre parênteses, para o que vem depois não parecer de um ramo."""
        who = self._target(step.target, None)
        level, skill = self._difficulty(step.difficulty), self._skill(step.skill)
        branches = "; ".join(
            f"se {word}, {_join([self.effect(e, actor='quem testou') for e in effects])}"
            for word, effects in (("passar", step.on_pass), ("falhar", step.on_fail))
            if effects
        )
        if branches and closed:
            return f"{who} testa {skill} ({level}; {branches})"
        return f"{who} testa {skill} ({level})" + (f"; {branches}" if branches else "")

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
            if trigger.resource is None:
                verb = {"up": "subir", "down": "descer", None: "mudar"}[trigger.direction]
                return f"Quando um recurso de alguém {verb}"
            # Sem artigo ("o Estresse", "a Sanidade"): o gênero do recurso não se sabe.
            verb = {"up": "ganhar", "down": "perder", None: "ganhar ou perder"}[trigger.direction]
            return f"Quando alguém {verb} {self._resource(trigger.resource)}"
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
            fact = self._fact(trigger.fact_id) if trigger.fact_id else "um fato"
            return f"Quando {fact} for revelado"
        if isinstance(trigger, OnItem):
            verb = "ganhar" if trigger.event == "item_gained" else "perder"
            item = self._item(trigger.item) if trigger.item else "um item"
            return f"Quando alguém {verb} {item}"
        if isinstance(trigger, OnTalk):
            who = self._npc(trigger.npc_id) if trigger.npc_id else "um NPC"
            about = (
                f" sobre «{self._topic(trigger.npc_id, trigger.topic_id)}»"
                if trigger.topic_id
                else ""
            )
            result = {True: " e passar no teste", False: " e falhar no teste", None: ""}[
                trigger.passed
            ]
            return f"Quando alguém falar com {who}{about}{result}"
        raise ValueError(f"gatilho sem frase: {trigger!r}")  # um teste garante que todos têm

    # --- condições ----------------------------------------------------------------------

    def conditions(
        self, conditions: Sequence[Condition | RuleCondition], *, grouped: bool = False
    ) -> str:
        """Uma lista de condições (todas precisam valer), ligadas por "e".

        Uma combinação (``any``, ``all``) ao lado de outra condição, ou com ``grouped``, vai entre
        parênteses: senão não se veria onde ela termina.
        """
        nested = grouped or len(conditions) > 1
        return _join([self.condition(c, nested=nested) for c in conditions])

    def condition(
        self,
        condition: Condition | RuleCondition,
        *,
        negated: bool = False,
        nested: bool = False,
    ) -> str:
        """Uma condição no futuro do subjuntivo, para ler depois de "se" ou "quando".

        "o grupo estiver em Vila"; negada, o "não" vai no verbo ("o grupo não estiver em Vila"), e o
        quantificador muda ("nenhum personagem tiver", "nem todos os personagens tiverem"), para a
        frase dizer o mesmo que o motor. ``nested`` põe uma combinação entre parênteses.
        """
        if isinstance(condition, (Not, RuleNot)):
            return self.condition(condition.condition, negated=not negated, nested=nested)
        if isinstance(condition, (AnyOf, RuleAnyOf, AllOf, RuleAllOf)):
            head = self._group_head(condition, negated)
            inner = "; ".join(self.condition(c, nested=True) for c in condition.of)
            text = f"{head}: {inner}"
            return f"({text})" if nested else text
        if isinstance(condition, TurnAtLeast):
            bound = f"antes do {condition.turn}" if negated else f"{condition.turn} ou mais"
            return f"o turno for {bound}"
        if isinstance(condition, FactRevealed):
            verb = "ainda não tiver" if negated else "já tiver"
            return f"{self._fact(condition.fact_id)} {verb} sido revelado"
        subject, verb, rest = self._clause(condition)
        if negated and subject in _QUANTIFIED:
            subject = _QUANTIFIED[subject]
        elif negated:
            verb = f"não {verb}"
        return " ".join(part for part in (subject, verb, rest) if part)

    def condition_head(self, condition: Condition | RuleCondition, *, negated: bool = False) -> str:
        """Só o começo de uma combinação ("ao menos uma destas valer"); de uma condição simples, a frase inteira."""
        if isinstance(condition, (Not, RuleNot)):
            return self.condition_head(condition.condition, negated=not negated)
        if isinstance(condition, (AnyOf, RuleAnyOf, AllOf, RuleAllOf)):
            return self._group_head(condition, negated)
        return self.condition(condition, negated=negated)

    @staticmethod
    def _group_head(condition: AnyOf | RuleAnyOf | AllOf | RuleAllOf, negated: bool) -> str:
        return {
            (True, False): "ao menos uma destas valer",
            (True, True): "nenhuma destas valer",
            (False, False): "todas estas valerem",
            (False, True): "nem todas estas valerem",
        }[(isinstance(condition, (AnyOf, RuleAnyOf)), negated)]

    def _clause(self, condition: Condition | RuleCondition) -> tuple[str, str, str]:
        """Sujeito, verbo e o resto de uma condição simples."""
        if isinstance(condition, AtLocation):
            return "o grupo", "estiver", f"em {self._location(condition.location_id)}"
        if isinstance(condition, NpcDown):
            return self._npc(condition.npc_id), "tiver", "caído"
        if isinstance(condition, NpcHostile):
            return self._npc(condition.npc_id), "estiver", "hostil"
        if isinstance(condition, BeatActive):
            return f"o marco {self._beat(condition.beat_id)}", "estiver", "em andamento"
        if isinstance(condition, BeatFailed):
            return f"o marco {self._beat(condition.beat_id)}", "tiver", "falhado"
        if isinstance(condition, (CarriesItem, RuleCarriesItem)):
            holder, _ = self._holder(condition.who, None)
            verb = "carregarem" if condition.who == "every_character" else "carregar"
            return holder, verb, self._item(condition.item)
        if isinstance(
            condition,
            (AttributeAtLeast, AttributeAtMost, RuleAttributeAtLeast, RuleAttributeAtMost),
        ):
            least = isinstance(condition, (AttributeAtLeast, RuleAttributeAtLeast))
            holder, verb = self._holder(condition.who, None)
            bound = "pelo menos" if least else "no máximo"
            return holder, verb, f"{self._name(condition.attribute)} de {bound} {condition.value}"
        if isinstance(condition, BeatDone):
            return f"o marco {self._beat(condition.beat_id)}", "estiver", "concluído"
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

    def effect(self, effect: Effect, *, actor: str = "essa pessoa") -> str:
        """Um efeito, no presente ("cada personagem ganha 1 de Estresse"); ``actor`` é como a frase chama quem age."""
        if isinstance(effect, RevealFact):
            return f"{self._fact(effect.fact_id)} é revelado"
        if isinstance(effect, BeatEffect):
            verb = {
                "activate_beat": "é ativado",
                "complete_beat": "é concluído",
                "fail_beat": "falha",
            }[effect.effect]
            return f"o marco {self._beat(effect.beat_id)} {verb}"
        who = self._target(effect.target, effect.npc_id, actor)
        if isinstance(effect, ChangeResource):
            resource = self._resource(effect.resource)
            step = _constant(effect.by)
            if step == 0:
                return f"o recurso {resource} {_of(who)} não muda"
            if step is not None:
                return f"{who} {'ganha' if step > 0 else 'perde'} {abs(step)} de {resource}"
            if (own := self._own(effect.by)) is not None:
                return (
                    f"{who} {'perde' if own.negative else 'ganha'} {resource} igual {own.equal_to}"
                )
            return f"o recurso {resource} {_of(who)} muda em {self.formula(effect.by, inline=True)}"
        if isinstance(effect, SetResource):
            own = self._own(effect.to, signed=False)
            to = (
                self.formula(effect.to, inline=True) if own is None else f"ser igual {own.equal_to}"
            )
            return f"o recurso {self._resource(effect.resource)} {_of(who)} passa a {to}"
        if isinstance(effect, DamageEffect):
            return f"{who} sofre {self._amount(effect.amount, 'dano')}"
        if isinstance(effect, HealEffect):
            return f"{who} recupera {self._amount(effect.amount, 'vida')}"
        if isinstance(effect, ChangeDisposition):
            step = _constant(effect.by)
            mood = f"o humor {_of(who)} com o grupo"
            if step == 0:
                return f"{mood} não muda"
            if step is not None:
                return f"{mood} {'melhora' if step > 0 else 'piora'} em {abs(step)}"
            if (own := self._own(effect.by)) is not None:
                return f"{mood} {'piora' if own.negative else 'melhora'} tanto quanto {own.value}"
            return f"{mood} muda em {self.formula(effect.by, inline=True)}"
        if isinstance(effect, ItemEffect):
            verb = "recebe" if effect.effect == "give_item" else "perde"
            return f"{who} {verb} {self._item(effect.item)}"
        raise ValueError(f"efeito sem frase: {effect!r}")

    def _amount(self, text: str, what: str) -> str:
        """A quantia de dano ou de vida: "1d4 de dano" ou, se cita um nome, "dano igual ao seu valor de Força"."""
        own = self._own(text, signed=False)
        if own is None:
            return f"{self.formula(text, inline=True)} de {what}"
        return f"{what} igual {own.equal_to}"

    def _own(self, text: str, *, signed: bool = True) -> _Own | None:
        """A conta que cita atributo ou recurso, dito como de quem recebe o efeito; ``None`` se não cita (ou não se lê).

        O motor faz a conta com os números do alvo: "Força de dano" não diria de quem ela é. ``signed`` tira o sinal
        da conta negada inteira, que a frase diz no verbo ("perde", "piora").
        """
        try:
            node = parse(text)
        except ExpressionError:
            return None
        if not identifiers(node):
            return None
        negative = signed and isinstance(node, Neg)
        inner = node.operand if negative and isinstance(node, Neg) else node
        names = _OwnPhrases(self.campaign, self.rules)
        return _Own(names._node(inner, parent=1), negative)

    # --- ação própria -------------------------------------------------------------------

    def action(self, action: Action) -> str:
        """A ação própria numa frase: o nome, o que ela pede e o que faz, na ordem dos passos."""
        aims = {"npc": "um NPC daqui", "character": "um personagem", "location": "um local"}
        notes = [f"alvo: {aims[action.param]}"] if action.param else []
        if action.role == "host":
            notes.append("só o anfitrião")
        head = f"{action.name} ({', '.join(notes)})" if notes else action.name
        return f"{head}: {_join([self._step(step) for step in action.steps])}."

    def _step(self, step: Step | Leaf) -> str:
        if isinstance(step, MoveStep):
            where = (
                "o local escolhido"
                if step.to_location_id is None
                else self._location(step.to_location_id)
            )
            return f"o grupo vai para {where}"
        if isinstance(step, CheckStep):
            text = f"testa {self._skill(step.skill)} ({self._difficulty(step.difficulty)})"
            branches = [
                f"se {word}, {_join([self._step(x) for x in leaves])}"
                for word, leaves in (("passar", step.on_pass), ("falhar", step.on_fail))
                if leaves
            ]
            return text + ("; " + "; ".join(branches) if branches else "")
        return self.effect(step, actor="quem usa")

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
            # Argumento que é ``se`` ou função vai entre parênteses (nível 1), senão os dois se misturam.
            args = [self._node(a, 1) for a in node.args]
            if node.func == "clamp":
                text = f"{args[0]}, no mínimo {args[1]} e no máximo {args[2]}"
            else:
                which = "o menor" if node.func == "min" else "o maior"
                text = f"{which} entre {_join(args)}"
            return f"({text})" if parent else text
        if isinstance(node, If):
            # O "senão se" encadeado fica sem parênteses (lê bem); o "então" aninhado, não.
            other = self._node(node.other)
            text = f"se {self._compare(node.cond)}, então {self._node(node.then, 1)}, senão {other}"
            return f"({text})" if parent else text
        raise ValueError(f"fórmula sem frase: {node!r}")

    def _compare(self, compare: Compare) -> str:
        return f"{self._node(compare.left)} {_COMPARE[compare.op]} {self._node(compare.right)}"

    # --- nomes --------------------------------------------------------------------------

    def _name(self, ident: str) -> str:
        return self._names.get(ident, ident)

    def _resource(self, resource_id: str | None) -> str:
        return self._name(resource_id or "")

    def _location(self, location_id: str | None) -> str:
        found = next((x for x in self.campaign.locations if x.id == location_id), None)
        return found.name if found else str(location_id)

    def _find_npc(self, npc_id: str | None) -> Npc | None:
        return next((x for x in self.campaign.npcs if x.id == npc_id), None)

    def _npc(self, npc_id: str | None) -> str:
        found = self._find_npc(npc_id)
        return found.name if found else str(npc_id)

    def _topic(self, npc_id: str | None, topic_id: str) -> str:
        npc = self._find_npc(npc_id)
        topics = npc.talk.topics if npc and npc.talk else []
        found = next((t for t in topics if t.id == topic_id), None)
        return found.label if found else topic_id

    def _beat(self, beat_id: str | None) -> str:
        found = next((x for x in self.campaign.beats if x.id == beat_id), None)
        return f"«{found.title}»" if found else f"«{beat_id}»"

    def _fact(self, fact_id: str | None) -> str:
        """O fato com o artigo: "o fato «…»", ou "um fato oculto" sem ``fact_text``."""
        if not self.fact_text:
            return "um fato oculto"
        found = next((x for x in self.campaign.facts if x.id == fact_id), None)
        if found is None:
            return f"o fato «{fact_id}»"
        text = found.text
        if len(text) > _FACT_CUT:
            text = text[: _FACT_CUT - 1].rstrip() + "…"
        return f"o fato «{text}»"

    def _skill(self, skill_id: str | None) -> str:
        found = next((x for x in self.rules.skills if x.id == skill_id), None)
        return found.name if found else str(skill_id)

    def _difficulty(self, difficulty_id: str) -> str:
        found = next((x for x in self.rules.difficulties if x.id == difficulty_id), None)
        return found.name if found else difficulty_id

    def _item(self, item: str) -> str:
        found = next((w for w in self.rules.weapons if w.id == item), None)
        return found.name if found else item

    def _holder(self, who: str, npc_id: str | None) -> tuple[str, str]:
        return {
            "any_character": ("algum personagem", "tiver"),
            "every_character": ("todos os personagens", "tiverem"),
            "actor": ("essa pessoa", "tiver"),
        }.get(who, (self._npc(npc_id), "tiver"))

    def _target(self, target: str, npc_id: str | None, actor: str = "essa pessoa") -> str:
        return {
            "actor": actor,
            "param": "o alvo escolhido",
            "each_character": "cada personagem",
            "npcs_here": "cada NPC do local",
        }.get(target, self._npc(npc_id))


@dataclass(frozen=True)
class _Own:
    """Uma conta em palavras ("o seu valor de Força + 1") e se ela veio negada inteira."""

    value: str
    negative: bool

    @property
    def equal_to(self) -> str:
        """O que vem depois de "igual": "ao seu valor de Força", "a 1d4 + o seu valor de Força"."""
        return f"ao {self.value[2:]}" if self.value.startswith("o ") else f"a {self.value}"


class _OwnPhrases(Phrases):
    """As mesmas frases, com o atributo ou o recurso dito como de quem recebe o efeito."""

    def _name(self, ident: str) -> str:
        return f"o seu valor de {super()._name(ident)}"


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
    """A preposição diante de quem: "dessa pessoa", "do alvo escolhido", "de cada personagem", "de Bram"."""
    for article, contracted in (("essa ", "dessa "), ("o ", "do "), ("a ", "da ")):
        if who.startswith(article):
            return contracted + who[len(article) :]
    return f"de {who}"


def _join(parts: Sequence[str]) -> str:
    """Partes ligadas como em português: "a", "a e b", "a, b e c"."""
    if len(parts) <= 1:
        return "".join(parts)
    return ", ".join(parts[:-1]) + " e " + parts[-1]


def _sentence(text: str) -> str:
    return text[:1].upper() + text[1:] + "."
