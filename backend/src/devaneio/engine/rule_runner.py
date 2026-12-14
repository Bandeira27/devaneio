"""O interpretador das regras "quando... então...": eventos novos entram, efeitos saem.

Puro como as outras ações: recebe o estado, devolve estado novo e os textos, sem I/O; os dados de
uma fórmula saem do ``Rng`` do estado. Quem dispara é ``game`` (depois de cada comando); aqui só se
interpreta. Cada efeito delega a uma ação que já existe (``apply_damage``, ``change_resource``...).

- **Ordem:** os eventos novos em ordem, e para cada um as regras na ordem da lista (sistema, depois
  campanha); o que um efeito gera entra no fim da fila (em largura). Mesma partida, mesmo resultado.
- **Uma vez por origem e por pessoa:** cada regra dispara no máximo uma vez por evento de origem (o
  do comando ou o de um marco ou fato) e por actor, por mais que a cascata volte a ela: um efeito que
  fere todo o grupo faz "quando alguém sofre dano" valer para cada um.
- **Trava:** passou de ``MAX_STEPS`` disparos ou de ``MAX_EVENTS`` eventos gerados numa ação, o
  motor para e registra ``rule_limit``. Não é limite de desenho (a carga acusa os ciclos); só
  garante que a mesa nunca trava.
- **Efeito que não se aplica é pulado:** curar quem está cheio, ferir por zero, revelar o já
  revelado, dar item a NPC. A regra segue com os outros efeitos. Só o efeito de marco que vem cedo
  demais (o marco ainda pendente: concluir sem estar ativo, ativar sem os exigidos) deixa rastro, o
  evento ``rule_skipped``, que só o anfitrião vê: nada o fará valer depois, e a campanha pode travar. O dado de uma fórmula já rolou
  quando o efeito é pulado: a partida continua reproduzível, só não há evento.
- **Mudança de recurso que o grupo não vê não dispara regra:** o efeito, que todos veem, a revelaria.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Protocol

from devaneio.rng import Rng
from devaneio.rules import (
    ExpressionError,
    RuleSystem,
    all_rules,
    declared_resources,
    evaluate,
    parse,
)
from devaneio.schema import (
    EVENTS_WITH_ACTOR,
    BeatEffect,
    BeatStatus,
    Campaign,
    ChangeDisposition,
    ChangeResource,
    DamageEffect,
    Effect,
    Event,
    GameState,
    HealEffect,
    ItemEffect,
    OnBeat,
    OnCheck,
    OnItem,
    OnMove,
    OnResourceChanged,
    OnReveal,
    OnTalk,
    RevealFact,
    Rule,
    SetResource,
    Trigger,
    can_see,
    effect_formula,
)

from .attributes import formula_values
from .beats import activate_beat, complete_beat, fail_beat
from .conditions import PASSED, rule_holds
from .damage import TargetKind, apply_damage
from .disposition import change_disposition
from .errors import EngineError
from .heal import heal
from .inventory import give_item, take_item
from .lookup import npc_ids_at
from .resources import change_resource, set_resource
from .reveal import reveal_fact

# Disparos de regra e eventos gerados por elas numa ação, no máximo. Altos de propósito: só existem
# para a mesa nunca travar (cada efeito copia o estado; um arquivo com muitos efeitos por regra e
# muitos personagens pesaria mesmo sem ciclo).
MAX_STEPS = 100
MAX_EVENTS = 200

_BEAT_ACTIONS = {
    "activate_beat": activate_beat,
    "complete_beat": complete_beat,
    "fail_beat": fail_beat,
}


class _Outcome(Protocol):
    """O resultado de uma ação do motor: o estado novo e a linha mecânica."""

    @property
    def state(self) -> GameState: ...

    @property
    def text(self) -> str: ...


# Quem: ``(tipo, id)`` de um personagem ou NPC.
Who = tuple[TargetKind, str]


@dataclass(frozen=True)
class RuleBudget:
    """O que uma ação já gastou de regras: disparos, eventos gerados e quem já disparou por qual origem.

    Atravessa as voltas de ``game`` (regras, marcos e fatos, regras de novo) numa mesma ação: cada
    ``apply_rules`` recebe o de antes e devolve o novo em ``RuleRun.budget``, sem mudar o que recebeu.
    """

    steps: int = 0
    events: int = 0
    fired: frozenset[tuple[int, str, Who | None]] = frozenset()
    limited: bool = False


@dataclass(frozen=True)
class RuleRun:
    """O estado depois das regras, os textos dos efeitos na ordem e o orçamento que sobrou."""

    state: GameState
    texts: tuple[str, ...]
    budget: RuleBudget


def apply_rules(
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    *,
    since: int,
    budget: RuleBudget,
) -> RuleRun:
    """Aplica as regras aos eventos do log a partir de ``since`` (e aos que elas gerarem).

    ``budget`` é o que esta ação já gastou; o gasto novo volta em ``RuleRun.budget``. Ao passar de
    ``MAX_STEPS`` disparos ou de ``MAX_EVENTS`` eventos gerados, o estado ganha um ``rule_limit`` e o
    orçamento fica ``limited``: a cascata para ali.
    """
    ordered = all_rules(rules, campaign)
    if not ordered or budget.limited:
        return RuleRun(state, (), budget)
    public = {
        r.id for r in declared_resources(rules, campaign) if can_see(r, host=False, owner=False)
    }
    steps, events, fired = budget.steps, budget.events, set(budget.fired)
    texts: list[str] = []
    # Cada evento novo é a sua própria origem; o que a cascata gera herda a origem de quem a gerou.
    queue = [(index, index) for index in range(since, len(state.events))]
    position = 0
    while position < len(queue):
        index, origin = queue[position]
        position += 1
        event = state.events[index]
        for rule in ordered:
            if not _matches(rule.on, event, public):
                continue
            actor = _actor(event)
            if (origin, rule.id, actor) in fired:
                continue
            if not all(rule_holds(c, state, actor) for c in rule.when):
                continue
            fired.add((origin, rule.id, actor))
            steps += 1
            before = len(state.events)
            if steps <= MAX_STEPS:
                for effect in rule.do:
                    state, effect_texts = _apply_lean(
                        effect, state, campaign, rules, actor, rule=rule
                    )
                    texts += effect_texts
                    if events + len(state.events) - before > MAX_EVENTS:
                        break
            events += len(state.events) - before
            if steps > MAX_STEPS or events > MAX_EVENTS:
                state = _limit(state, rule)
                texts.append(state.events[-1].text)
                return RuleRun(
                    state, tuple(texts), RuleBudget(steps, events, frozenset(fired), True)
                )
            queue += [(new, origin) for new in range(before, len(state.events))]
    return RuleRun(state, tuple(texts), RuleBudget(steps, events, frozenset(fired)))


def _matches(trigger: Trigger, event: Event, public: set[str]) -> bool:
    """O evento é do tipo do gatilho e passa nos filtros dele."""
    if event.kind != trigger.event:
        return False
    data = event.data
    if isinstance(trigger, OnMove):
        return _fits(trigger.to_location_id, data.get("to_location_id")) and _fits(
            trigger.from_location_id, data.get("from_location_id")
        )
    if isinstance(trigger, OnCheck):
        passed = data.get("outcome") in PASSED
        return _fits(trigger.skill_id, data.get("skill_id")) and _fits(trigger.passed, passed)
    if isinstance(trigger, OnResourceChanged):
        resource = data.get("resource_id")
        direction = "up" if int(data.get("delta", 0)) > 0 else "down"
        return (
            resource in public
            and _fits(trigger.resource, resource)
            and _fits(trigger.direction, direction)
        )
    if isinstance(trigger, OnBeat):
        return _fits(trigger.beat_id, data.get("beat_id"))
    if isinstance(trigger, OnReveal):
        return _fits(trigger.fact_id, data.get("fact_id"))
    if isinstance(trigger, OnItem):
        return _fits(trigger.item, data.get("item"))
    if isinstance(trigger, OnTalk):
        return (
            data.get("free") is not True  # a conversa sem tópico nunca dispara regra
            and _fits(trigger.npc_id, data.get("npc_id"))
            and _fits(trigger.topic_id, data.get("topic_id"))
            and _fits(trigger.passed, data.get("passed"))
        )
    return True


def _fits(wanted: object, found: object) -> bool:
    """Filtro ausente aceita qualquer valor; presente, só o igual."""
    return wanted is None or wanted == found


def _actor(event: Event) -> Who | None:
    """Quem o evento afeta: quem testou ou falou, quem recebeu, quem carrega o recurso ou o item."""
    if event.kind not in EVENTS_WITH_ACTOR:
        return None
    keys = (
        ("actor_kind", "actor_id")
        if event.kind in ("check", "talk")
        else ("target_kind", "target_id")
    )
    kind, who = event.data.get(keys[0]), event.data.get(keys[1])
    if who is None:
        return None
    if kind == "character":
        return ("character", str(who))
    if kind == "npc":
        return ("npc", str(who))
    return None


def _targets(effect: Effect, state: GameState, actor: Who | None) -> list[Who]:
    """Em quem o efeito age, na ordem do estado; vazio quando não há em quem agir."""
    if isinstance(effect, (RevealFact, BeatEffect)):
        return []  # agem no mundo, não em alguém
    if effect.target == "actor":
        return [actor] if actor is not None else []
    if effect.target == "each_character":
        return [("character", c) for c in state.characters]
    if effect.target == "npc":
        return [("npc", effect.npc_id or "")]
    if effect.target == "npcs_here":
        here = npc_ids_at(state, state.current_location_id)
        return [("npc", n) for n in state.npcs if n in here and state.npcs[n].alive]
    return []


def _apply_lean(
    effect: Effect,
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    actor: Who | None,
    *,
    rule: Rule,
) -> tuple[GameState, list[str]]:
    """``_apply`` sem copiar o log a cada efeito.

    As ações só acrescentam ao log, nunca o leem; as condições, que leem (``check_passed``), são
    avaliadas antes, sobre o estado inteiro. O efeito roda sobre o estado sem o log antigo e o log
    volta depois, sem cópia: o resultado é o mesmo, e o custo não cresce com a história da partida.
    """
    lean = state.model_copy(update={"events": []})
    after, texts = _apply(effect, lean, campaign, rules, actor, rule=rule)
    if after is lean:
        return state, texts
    return after.model_copy(update={"events": [*state.events, *after.events]}), texts


def _apply(
    effect: Effect,
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    actor: Who | None,
    *,
    rule: Rule,
) -> tuple[GameState, list[str]]:
    """Um efeito, em cada alvo; o que não se aplica num alvo é pulado sem parar os outros."""
    if isinstance(effect, RevealFact):
        return _try(state, lambda: reveal_fact(state, campaign, fact_id=effect.fact_id))
    if isinstance(effect, BeatEffect):
        action = _BEAT_ACTIONS[effect.effect]
        after, beat_texts = _try(state, lambda: action(state, campaign, beat_id=effect.beat_id))
        if after is state and state.beats.get(effect.beat_id) is BeatStatus.PENDING:
            return _skipped(state, campaign, rule, effect)
        return after, beat_texts
    texts: list[str] = []
    for target in _targets(effect, state, actor):
        state, more = _apply_to(effect, state, campaign, rules, target)
        texts += more
    return state, texts


def _apply_to(
    effect: Effect,
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    target: Who,
) -> tuple[GameState, list[str]]:
    """Um efeito num alvo; as fórmulas usam os números do alvo e o ``Rng`` do estado."""
    target_kind, who = target
    if isinstance(effect, ItemEffect):
        if target_kind != "character":
            return state, []  # NPC não tem inventário
        action = give_item if effect.effect == "give_item" else take_item
        return _try(state, lambda: action(state, character_id=who, item=effect.item))
    formula = effect_formula(effect)
    if formula is None:
        return state, []
    rolled = _roll(formula, state, target_kind, who)
    if rolled is None:
        return state, []
    value, state = rolled
    if isinstance(effect, ChangeResource):
        return _try(
            state,
            lambda: change_resource(
                state,
                campaign,
                rules,
                target_kind=target_kind,
                target_id=who,
                resource_id=effect.resource,
                by=value,
            ),
        )
    if isinstance(effect, SetResource):
        resource = next(
            (r for r in declared_resources(rules, campaign) if r.id == effect.resource), None
        )
        if resource is None:  # a carga confere; partida salva com conteúdo trocado pula
            return state, []
        bounded = min(resource.max, max(resource.min, value))
        return _try(
            state,
            lambda: set_resource(
                state,
                campaign,
                rules,
                target_kind=target_kind,
                target_id=who,
                resource_id=effect.resource,
                value=bounded,
            ),
        )
    if isinstance(effect, DamageEffect):
        if value <= 0:  # zero ou menos não fere: nem evento, nem regra disparada por um dano nulo
            return state, []
        return _try(
            state,
            lambda: apply_damage(
                state,
                campaign,
                target_kind=target_kind,
                target_id=who,
                amount=value,
                source=effect.source,
            ),
        )
    if isinstance(effect, HealEffect):
        return _try(
            state,
            lambda: heal(
                state,
                campaign,
                target_kind=target_kind,
                target_id=who,
                amount=value,
                source=effect.source,
            ),
        )
    if isinstance(effect, ChangeDisposition) and target_kind == "npc":
        return _try(state, lambda: change_disposition(state, campaign, npc_id=who, by=value))
    return state, []


def _roll(
    formula: str, state: GameState, kind: TargetKind, who: str
) -> tuple[int, GameState] | None:
    """O valor da fórmula com os números do alvo; ``None`` se o alvo não existe ou falta um nome."""
    holder = state.characters.get(who) if kind == "character" else state.npcs.get(who)
    if holder is None:
        return None
    rng = Rng(state.rng_seed, state.rng_draws)
    try:
        total = evaluate(
            parse(formula), formula_values(holder.attributes, holder.resources), rng
        ).total
    except ExpressionError:
        return None
    return total, state.model_copy(update={"rng_draws": rng.draws})


def _try(state: GameState, action: Callable[[], _Outcome]) -> tuple[GameState, list[str]]:
    """Roda a ação; se ela recusa (``EngineError``), o efeito é pulado e o estado fica como estava."""
    try:
        result = action()
    except EngineError:
        return state, []
    if result.state is state:  # nada mudou (recurso no limite, item que não estava lá)
        return state, []
    return result.state, [result.text]


_BEAT_VERBS = {"activate_beat": "ativar", "complete_beat": "concluir", "fail_beat": "fazer falhar"}


def _skipped(
    state: GameState, campaign: Campaign, rule: Rule, effect: BeatEffect
) -> tuple[GameState, list[str]]:
    """O rastro de um efeito de marco que veio cedo demais: o anfitrião sabe que ele foi pulado e por quê."""
    beat = next(b for b in campaign.beats if b.id == effect.beat_id)
    missing = [
        next((b.title for b in campaign.beats if b.id == r), r)
        for r in beat.requires
        if state.beats.get(r) is not BeatStatus.DONE
    ]
    if effect.effect == "activate_beat" and missing:
        why = f"faltam concluir {', '.join(missing)}"
    else:
        why = "o marco ainda não está ativo"
    text = (
        f"A regra '{rule.name or rule.id}' tentou {_BEAT_VERBS[effect.effect]} o marco "
        f"'{beat.title}', mas {why}: o efeito foi pulado e nada o refará."
    )
    new_state = state.model_copy(deep=True)
    new_state.events.append(
        Event(
            turn=state.turn,
            kind="rule_skipped",
            text=text,
            data={"rule_id": rule.id, "effect": effect.effect, "beat_id": effect.beat_id},
        )
    )
    return new_state, [text]


def _limit(state: GameState, rule: Rule) -> GameState:
    """O evento que avisa o anfitrião de que a trava parou a cascata."""
    text = (
        f"As regras pararam aqui: passaram de {MAX_STEPS} disparos ou de {MAX_EVENTS} efeitos numa "
        f"só ação (a última foi '{rule.id}'). Confira os ciclos e o tamanho das regras."
    )
    new_state = state.model_copy(deep=True)
    new_state.events.append(
        Event(
            turn=state.turn,
            kind="rule_limit",
            text=text,
            data={"rule_id": rule.id},
        )
    )
    return new_state
