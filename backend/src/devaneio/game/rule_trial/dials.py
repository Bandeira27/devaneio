"""Os ajustes da situação: cada condição da regra vira um botão (``Knob``) e o jeito de pôr o valor dele no estado.

Um ajuste desconhecido, do tipo errado ou fora dos limites não é erro: a regra pode ter mudado desde que a pessoa o escolheu,
e o que não serve volta ao valor de partida ou ao limite.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass

from devaneio.engine import starting_location
from devaneio.rules import RuleSystem, declared_resources
from devaneio.schema import (
    AttributeAtLeast,
    AttributeAtMost,
    BeatActive,
    BeatDone,
    BeatFailed,
    BeatStatus,
    Campaign,
    CarriesItem,
    CheckPassed,
    Condition,
    Event,
    FactRevealed,
    GameState,
    NpcDown,
    NpcHostile,
    OnItem,
    OnReveal,
    OnTurnEnd,
    ResourceAtLeast,
    ResourceAtMost,
    RuleAttributeAtLeast,
    RuleAttributeAtMost,
    RuleCarriesItem,
    RuleCondition,
    RuleResourceAtLeast,
    RuleResourceAtMost,
    TurnAtLeast,
)

from .trigger_event import Actor, Plan, check_event, holder, resource_range, settled_beats, topic_of

SAMPLE_ID = "exemplo"
SAMPLE_NAME = "Personagem de exemplo"
SAMPLE: Actor = ("character", SAMPLE_ID)
_YES, _NO = "yes", "no"
_POINTS = {
    BeatStatus.PENDING: "Não começou",
    BeatStatus.ACTIVE: "Em andamento",
    BeatStatus.DONE: "Concluído",
    BeatStatus.FAILED: "Falhou",
}
_TURNS = 20  # até onde o turno se ajusta, no mínimo

KnobValue = int | str
# As condições de um assunto de conversa são as de marco e fato; as da regra têm tipos próprios de recurso.
AnyCondition = RuleCondition | Condition
ResourceCondition = RuleResourceAtLeast | RuleResourceAtMost | ResourceAtLeast | ResourceAtMost
RESOURCE_CONDITIONS = (RuleResourceAtLeast, RuleResourceAtMost, ResourceAtLeast, ResourceAtMost)
AttributeCondition = RuleAttributeAtLeast | RuleAttributeAtMost | AttributeAtLeast | AttributeAtMost
ATTRIBUTE_CONDITIONS = (
    RuleAttributeAtLeast,
    RuleAttributeAtMost,
    AttributeAtLeast,
    AttributeAtMost,
)
Adjust = Mapping[str, KnobValue]


@dataclass(frozen=True)
class KnobOption:
    """Uma opção de um ajuste de escolha."""

    value: str
    label: str


@dataclass(frozen=True)
class Knob:
    """Um ajuste da situação: um número entre ``min`` e ``max`` ou, com ``options``, uma escolha."""

    id: str
    label: str
    value: KnobValue
    min: int | None = None
    max: int | None = None
    options: tuple[KnobOption, ...] = ()


@dataclass(frozen=True)
class Dial:
    """Um ajuste e como o valor dele entra no estado (``put`` muda o estado que recebe).

    ``past`` marca o que já tinha acontecido: entra só com a situação de volta a antes do evento. ``last``, o que a história
    da campanha pode mudar sozinha (marcos e fatos): entra de novo depois dela, para valer o que se escolheu.
    """

    knob: Knob
    put: Callable[[GameState], None]
    past: bool = False
    last: bool = False


def choice(knob: Knob, adjust: Adjust) -> Knob:
    """A escolha com o valor pedido, se é uma das opções; senão, com o de partida."""
    asked = adjust.get(knob.id)
    value = next((o.value for o in knob.options if o.value == asked), knob.value)
    return Knob(knob.id, knob.label, value, options=knob.options)


def options(pairs: Sequence[tuple[str, str]]) -> tuple[KnobOption, ...]:
    """As opções a partir de pares (valor, texto)."""
    return tuple(KnobOption(value, label) for value, label in pairs)


@dataclass(frozen=True)
class DialMaker:
    """Faz o ajuste de cada condição simples de ``asked``; ``state`` é a situação de partida, que dá os valores iniciais."""

    asked: Sequence[AnyCondition]
    state: GameState
    campaign: Campaign
    rules: RuleSystem
    event: Plan
    adjust: Adjust

    def of(self, condition: AnyCondition) -> Dial | None:
        """O ajuste da condição, ou ``None`` se não há o que escolher (o local é da situação inteira)."""
        if isinstance(condition, NpcDown):
            return self._npc(condition.npc_id)
        if isinstance(condition, NpcHostile):
            return self._mood(condition.npc_id)
        if isinstance(condition, (BeatActive, BeatDone, BeatFailed)):
            return self._beat(condition.beat_id)
        if isinstance(condition, FactRevealed):
            return self._fact(condition.fact_id)
        if isinstance(condition, (CarriesItem, RuleCarriesItem)):
            return self._item(condition)
        if isinstance(condition, ATTRIBUTE_CONDITIONS):
            return self._attribute(condition)
        if isinstance(condition, TurnAtLeast):
            return self._turn()
        if isinstance(condition, CheckPassed):
            return self._check(condition)
        if isinstance(condition, RESOURCE_CONDITIONS):
            return self._resource(condition)
        return None

    def place(self) -> Dial:
        """Onde o grupo está."""
        places = options([(p.id, p.name) for p in self.campaign.locations])
        here = self.state.current_location_id
        knob = choice(Knob("location", "Onde o grupo está", here, options=places), self.adjust)

        def put(state: GameState) -> None:
            state.current_location_id = str(knob.value)

        return Dial(knob, put)

    def _npc(self, npc_id: str) -> Dial:
        knob = self._yes_no(f"npc_down:{npc_id}", self._npc_name(npc_id), ("De pé", "Caído"))

        def put(state: GameState) -> None:
            if knob.value == _YES:
                state.npcs[npc_id].alive = False
                state.npcs[npc_id].hp = 0

        return Dial(knob, put)

    def _beat(self, beat_id: str) -> Dial | None:
        if beat_id in settled_beats(self.campaign, self.event):
            return None  # o próprio evento decide
        title = next((b.title for b in self.campaign.beats if b.id == beat_id), beat_id)
        points = options([(point.value, name) for point, name in _POINTS.items()])
        start = self.state.beats[beat_id].value
        knob = choice(
            Knob(f"beat:{beat_id}", f"Marco: {title}", start, options=points), self.adjust
        )

        def put(state: GameState) -> None:
            state.beats[beat_id] = BeatStatus(str(knob.value))

        return Dial(knob, put, last=True)

    def _mood(self, npc_id: str) -> Dial | None:
        topic = topic_of(self.campaign, self.event)
        if topic is not None and not topic.parley and npc_id == self.event.target_id:
            return None  # quem está hostil não conversa sobre isso
        limit = self.rules.dispositions.hostile_below
        knob = self._yes_no(
            f"npc_hostile:{npc_id}",
            f"Humor de {self._npc_name(npc_id)}",
            ("Não hostil", "Hostil"),
            start=self.state.npcs[npc_id].disposition < limit,
        )

        def put(state: GameState) -> None:
            npc = state.npcs[npc_id]
            if knob.value == _YES:
                npc.disposition = min(npc.disposition, limit - 1)
            else:
                npc.disposition = max(npc.disposition, limit)

        return Dial(knob, put)

    def _fact(self, fact_id: str) -> Dial | None:
        if isinstance(self.event.trigger, OnReveal) and fact_id == self.event.target_id:
            return None  # o próprio evento o revela
        text = next((f.text for f in self.campaign.facts if f.id == fact_id), fact_id)
        known = fact_id in self.state.revealed_facts
        knob = self._yes_no(f"fact:{fact_id}", f"Fato: {text}", ("Oculto", "Revelado"), start=known)

        def put(state: GameState) -> None:
            if knob.value == _YES:
                state.revealed_facts.setdefault(fact_id, state.turn)
            else:
                state.revealed_facts.pop(fact_id, None)

        return Dial(knob, put, last=True)

    def _item(self, condition: CarriesItem | RuleCarriesItem) -> Dial | None:
        item, trigger = condition.item, self.event.trigger
        if isinstance(trigger, OnItem) and trigger.event == "item_gained" and trigger.item == item:
            return None  # o próprio evento o entrega
        if self._asks_an_npc(condition.who):
            return None
        name = next((w.name for w in self.rules.weapons if w.id == item), item)
        carries = item in self.state.characters[SAMPLE_ID].inventory
        names = ("O personagem não carrega", "O personagem carrega")
        knob = self._yes_no(f"item:{item}", name, names, start=carries)

        def put(state: GameState) -> None:
            bag = state.characters[SAMPLE_ID].inventory
            if knob.value == _NO:
                bag[:] = [other for other in bag if other != item]
            elif item not in bag:
                bag.append(item)

        return Dial(knob, put)

    def _attribute(self, condition: AttributeCondition) -> Dial | None:
        attribute = next((a for a in self.rules.attributes if a.id == condition.attribute), None)
        if attribute is None or self._asks_an_npc(condition.who):
            return None
        start = self.state.characters[SAMPLE_ID].attributes[attribute.id]
        label = f"{attribute.name} do personagem"
        knob = self._number(
            Knob(f"attribute:{attribute.id}", label, start, min=attribute.min, max=attribute.max)
        )

        def put(state: GameState) -> None:
            state.characters[SAMPLE_ID].attributes[attribute.id] = int(knob.value)

        return Dial(knob, put)

    def _asks_an_npc(self, who: str) -> bool:
        """A condição é de quem o evento afeta, e desta vez é um NPC: ela não vale, e não há o que ajustar."""
        return who == "actor" and self.event.actor[0] == "npc"

    def _turn(self) -> Dial:
        low = 1 if isinstance(self.event.trigger, OnTurnEnd) else 0
        latest = max(c.turn for c in self.asked if isinstance(c, TurnAtLeast))
        high = max(_TURNS, latest * 2)
        knob = self._number(Knob("turn", "Turno", self.state.turn, min=low, max=high))

        def put(state: GameState) -> None:
            state.turn = int(knob.value)

        return Dial(knob, put)

    def _check(self, condition: CheckPassed) -> Dial:
        skill_id = condition.skill_id
        knob = self._check_knob(condition)

        def put(state: GameState) -> None:
            if knob.value != _YES:
                return
            passed = check_event(
                state, self.rules, actor=SAMPLE, name=SAMPLE_NAME, skill_id=skill_id, passed=True
            )
            # O motor tira do log onde o teste foi: a história começa no lugar dele e dali anda.
            here = starting_location(state)
            place = condition.location_id or self._free_place(skill_id, here)
            trip = [_walk(state, place, here)] if place != here else []
            state.events[:0] = [passed, *trip]

        return Dial(knob, put, past=True)

    def _check_knob(self, condition: CheckPassed) -> Knob:
        skill_id, place = condition.skill_id, condition.location_id
        skill = next((s.name for s in self.rules.skills if s.id == skill_id), skill_id)
        where = next((f" em {p.name}" for p in self.campaign.locations if p.id == place), "")
        return self._yes_no(
            f"check_passed:{skill_id}" + (f":{place}" if place else ""),
            f"Antes disso, teste de {skill}{where}",
            ("Ninguém passou", "Alguém passou"),
        )

    def _free_place(self, skill_id: str, here: str) -> str:
        """Um local para o teste feito "em qualquer lugar" que não desminta os ajustes de "ninguém passou" ali."""
        taken = {
            c.location_id
            for c in self.asked
            if isinstance(c, CheckPassed)
            and c.skill_id == skill_id
            and self._check_knob(c).value != _YES
        }
        places = [here, *(p.id for p in self.campaign.locations)]
        return next((p for p in places if p not in taken), here)

    def _resource(self, condition: ResourceCondition) -> Dial | None:
        declared = declared_resources(self.rules, self.campaign)
        resource = next((r for r in declared if r.id == condition.resource), None)
        if resource is None:
            return None
        who = SAMPLE
        if condition.who == "npc":
            who = ("npc", condition.npc_id or "")
        elif condition.who == "actor":
            who = self.event.actor
        npc = who[0] == "npc"
        whose = f"de {self._npc_name(who[1])}" if npc else "do personagem"
        label, low, high = f"{resource.name} {whose}", resource.min, resource.max
        if self.event.resource == resource and self.event.actor == who:
            low, high = resource_range(resource, self.event.step)
            label += ", depois de " + ("subir" if self.event.step > 0 else "descer")
        start = holder(self.state, who).resources[resource.id]
        knob_id = f"resource:{who[0]}:" + (f"{who[1]}:" if npc else "") + resource.id
        knob = self._number(Knob(knob_id, label, start, min=low, max=high))

        def put(state: GameState) -> None:
            holder(state, who).resources[resource.id] = int(knob.value)

        return Dial(knob, put)

    def _npc_name(self, npc_id: str) -> str:
        return next((n.name for n in self.campaign.npcs if n.id == npc_id), npc_id)

    def _yes_no(
        self, knob_id: str, label: str, names: tuple[str, str], *, start: bool = False
    ) -> Knob:
        both = options([(_NO, names[0]), (_YES, names[1])])
        return choice(Knob(knob_id, label, _YES if start else _NO, options=both), self.adjust)

    def _number(self, knob: Knob) -> Knob:
        low, high = knob.min or 0, knob.max or 0
        asked = self.adjust.get(knob.id)
        value = asked if isinstance(asked, int) else int(knob.value)
        return Knob(knob.id, knob.label, min(high, max(low, value)), min=low, max=high)


def _walk(state: GameState, away: str, to: str) -> Event:
    data = {"from_location_id": away, "to_location_id": to}
    return Event(turn=state.turn, kind="move", data=data)
