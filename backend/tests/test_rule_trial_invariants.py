"""O que vale para qualquer regra válida testada sem mesa: regras sorteadas com semente fixa, ajustes também."""

from devaneio.game import try_rule
from devaneio.rng import Rng
from devaneio.rules import campaign_cycles, validate_campaign_against_rules
from devaneio.schema import Campaign

ROUNDS = 250
PLACES = ("vila", "floresta", "ruinas")
NPCS = ("ferreiro", "sacerdote")
BEATS = ("chegada", "pista", "confronto")
SKILLS = ("investigar", "persuadir")
WITH_ACTOR = ("check", "damage", "heal", "resource_changed", "item_gained", "item_lost", "talk")
EVENTS = (*WITH_ACTOR, "move", "turn_end", "beat_activated", "beat_done", "beat_failed", "reveal")
FACTS = ("ferreiro-segredo", "sacerdote-segredo")
ITEMS = ("adaga", "mapa")
POINTS = {"beat_active": "active", "beat_done": "done", "beat_failed": "failed"}
SIMPLE = (
    "at_location",
    "npc_down",
    "npc_hostile",
    *POINTS,
    "fact_revealed",
    "carries_item",
    "attribute",
    "turn_at_least",
    "check_passed",
    "resource",
)


class Maker:
    """Sorteia regras e ajustes; a mesma semente dá sempre os mesmos."""

    def __init__(self, seed):
        self.rng = Rng(seed)

    def upto(self, top):
        return self.rng.roll(top + 1) - 1

    def pick(self, items):
        return items[self.upto(len(items) - 1)]

    def rule(self, rule_id):
        event = self.pick(EVENTS)
        actor = event in WITH_ACTOR
        when = [self.condition(actor, depth=2) for _ in range(self.upto(3))]
        return {
            "id": rule_id,
            "name": rule_id.capitalize(),
            "on": self.trigger(event),
            "when": when,
            "do": [self.step(actor)],
            # Com "senão", o resultado contado é sempre o da primeira vez que a regra ouviu o evento.
            "otherwise": [self.step(actor)] if when else [],
        }

    def trigger(self, event):
        filters = {
            "move": {"to_location_id": self.pick((None, "floresta", "ruinas"))},
            "check": {"skill_id": self.pick((None, *SKILLS)), "passed": self.pick((None, False))},
            "resource_changed": {
                "resource": self.pick((None, "STRESS", "MANA")),
                "direction": self.pick((None, "up", "down")),
            },
            "talk": {"npc_id": self.pick((None, *NPCS))},
            "reveal": {"fact_id": self.pick((None, "sacerdote-segredo"))},
        }
        if event.startswith("beat"):
            return {"event": event, "beat_id": self.pick((None, *BEATS))}
        return {"event": event, **filters.get(event, {})}

    def condition(self, actor, depth):
        shape = self.pick(("simple", "simple", "simple", "any", "all", "not")) if depth else ""
        if shape in ("any", "all"):
            inside = [self.condition(actor, depth - 1) for _ in range(1 + self.upto(2))]
            return {"kind": shape, "of": inside}
        if shape == "not":
            return {"kind": "not", "condition": self.condition(actor, depth - 1)}
        kind = self.pick(SIMPLE)
        if kind == "resource":
            return self.resource(actor)
        who = self.pick(("any_character", "every_character", *(["actor"] if actor else [])))
        if kind == "attribute":
            bound = self.pick(("attribute_at_least", "attribute_at_most"))
            return {"kind": bound, "who": who, "attribute": "FOR", "value": self.upto(5)}
        if kind in POINTS:
            return {"kind": kind, "beat_id": self.pick(BEATS)}
        fields = {
            "at_location": {"location_id": self.pick(PLACES)},
            "npc_down": {"npc_id": self.pick(NPCS)},
            "npc_hostile": {"npc_id": self.pick(NPCS)},
            "fact_revealed": {"fact_id": self.pick(FACTS)},
            "carries_item": {"who": who, "item": self.pick(ITEMS)},
            "turn_at_least": {"turn": self.upto(8)},
            "check_passed": {
                "skill_id": self.pick(SKILLS),
                "location_id": self.pick((None, *PLACES)),
            },
        }
        return {"kind": kind, **fields[kind]}

    def resource(self, actor):
        who = self.pick(("any_character", "every_character", "npc", *(["actor"] if actor else [])))
        return {
            "kind": self.pick(("resource_at_least", "resource_at_most")),
            "who": who,
            "npc_id": self.pick(NPCS) if who == "npc" else None,
            "resource": self.pick(("STRESS", "MANA")),
            "value": self.upto(5),
        }

    def step(self, actor):
        if self.upto(3):
            return self.effect(actor)
        return {
            "effect": "check",
            "target": self.pick(("actor", "each_character")) if actor else "each_character",
            "skill": self.pick(SKILLS),
            "difficulty": "normal",
            "on_pass": [self.effect(True)],
            "on_fail": [self.effect(True)],
        }

    def effect(self, actor):
        target = self.pick(("each_character", "npcs_here", *(["actor"] if actor else [])))
        return self.pick(
            (
                {"effect": "damage", "target": target, "amount": "1d6"},
                {"effect": "heal", "target": target, "amount": "1"},
                {"effect": "change_resource", "target": target, "resource": "STRESS", "by": "1d4"},
                {"effect": "set_resource", "target": target, "resource": "MANA", "to": "2"},
                {"effect": "give_item", "target": "each_character", "item": "mapa"},
                {"effect": "reveal_fact", "fact_id": "ferreiro-segredo"},
                {"effect": "complete_beat", "beat_id": self.pick(BEATS)},
            )
        )

    def adjust(self, knobs):
        return {
            k.id: self.pick([o.value for o in k.options])
            if k.options
            else k.min + self.upto(k.max - k.min)
            for k in knobs
        }


def simple_ones(conditions):
    """As condições simples, fora dos grupos e das negações."""
    for condition in conditions:
        if condition["kind"] in ("any", "all"):
            yield from simple_ones(condition["of"])
        elif condition["kind"] == "not":
            yield from simple_ones([condition["condition"]])
        else:
            yield condition


def promised(condition, rule, knobs):
    """O que os ajustes dizem da condição simples; ``None`` se não dizem ou se outro ajuste, ou o evento, a contradiz."""
    kind = condition["kind"]
    if kind == "at_location":
        here = knobs.get("location") or rule["on"].get("to_location_id")
        return here and here == condition["location_id"]
    if kind == "turn_at_least":
        return knobs["turn"] >= condition["turn"]
    if kind == "npc_down":
        return knobs[f"npc_down:{condition['npc_id']}"] == "yes"
    if kind in POINTS:
        said = knobs.get(f"beat:{condition['beat_id']}")
        return said and said == POINTS[kind]
    if kind == "fact_revealed":
        said = knobs.get(f"fact:{condition['fact_id']}")
        return said and said == "yes"
    if kind == "npc_hostile":
        if knobs.get(f"npc_down:{condition['npc_id']}") == "yes":
            return False
        if rule["on"]["event"] == "damage":
            return None  # o golpe do evento pode derrubá-lo
        said = knobs.get(f"npc_hostile:{condition['npc_id']}")
        return said and said == "yes"
    if kind in ("carries_item", "attribute_at_least", "attribute_at_most"):
        if condition["who"] == "actor" and knobs.get("actor", "character") != "character":
            return False
        if kind == "carries_item":
            return knobs[f"item:{condition['item']}"] == "yes"
        value = knobs[f"attribute:{condition['attribute']}"]
        at_least = kind == "attribute_at_least"
        return value >= condition["value"] if at_least else value <= condition["value"]
    if kind == "check_passed":
        return promised_check(condition, rule, knobs)
    who = f"npc:{condition['npc_id']}" if condition["who"] == "npc" else "character"
    if condition["who"] == "actor":
        who = knobs.get("actor", "character")
        who = who if who.startswith("npc:") else "character"
    value = knobs[f"resource:{who}:{condition['resource']}"]
    if kind == "resource_at_least":
        return value >= condition["value"]
    return value <= condition["value"]


def promised_check(condition, rule, knobs):
    place = condition["location_id"]
    anywhere = f"check_passed:{condition['skill_id']}"
    if knobs[f"{anywhere}:{place}" if place else anywhere] == "yes":
        return True
    said = [knobs.get(f"{anywhere}:{p}") for p in PLACES]
    if rule["on"]["event"] in ("check", "talk"):
        return None  # "antes disso" não fala do teste do próprio evento
    if place is None:
        return None if "yes" in said else False
    return None if knobs.get(anywhere) == "yes" and said == ["no"] * 3 else False


def disagreements(raw, checked, rule, knobs):
    """As condições cujo veredito não é o que os ajustes prometem, ou o que as de dentro somam."""
    negated = False
    while raw["kind"] == "not":
        negated, raw = not negated, raw["condition"]
    if raw["kind"] in ("any", "all"):
        inner = [c.holds for c in checked.inner]
        expected = any(inner) if raw["kind"] == "any" else all(inner)
        for part, seen in zip(raw["of"], checked.inner, strict=True):
            yield from disagreements(part, seen, rule, knobs)
    else:
        expected = promised(raw, rule, knobs)
    if expected is not None and checked.holds != (expected != negated):
        yield raw, checked


def test_any_valid_rule_is_tried_and_sees_what_the_adjustments_say(campaign_data, rules):
    make = Maker(201)
    topic = {"id": "oficio", "label": "O ofício", "text": "Trabalho o ferro."}
    campaign_data["npcs"][0]["talk"] = {"topics": [topic]}
    campaign_data["resources"] = [
        {"id": "STRESS", "name": "Estresse", "max": 6},
        {"id": "MANA", "name": "Mana", "max": 5, "default": 5},
    ]
    explained, ran = 0, set()
    for seed in range(ROUNDS):
        rule = make.rule("sorteada")
        campaign = Campaign.model_validate({**campaign_data, "rules": [rule]})
        if campaign_cycles(campaign, rules):
            rule["cycle_ack"] = {"cycle": ["sorteada"], "reason": "uma vez por origem"}
            campaign = Campaign.model_validate({**campaign_data, "rules": [rule]})
        assert validate_campaign_against_rules(campaign, rules) == []

        first = try_rule(campaign, rules, "sorteada", adjust={}, seed=seed)
        adjust = make.adjust(first.knobs)
        trial = try_rule(campaign, rules, "sorteada", adjust=adjust, seed=seed)
        assert trial == try_rule(campaign, rules, "sorteada", adjust=adjust, seed=seed)

        if trial.outcome is None:
            assert trial.problem
            continue
        explained += 1
        ran.add(trial.outcome.ran)
        knobs = {k.id: k.value for k in trial.knobs}
        seen = trial.outcome.conditions
        for raw, checked in zip(rule["when"], seen, strict=True):
            assert list(disagreements(raw, checked, rule, knobs)) == [], (rule, knobs)
        assert (trial.outcome.ran == "then") == all(c.holds for c in seen)
    assert explained > ROUNDS * 0.8
    assert ran == {"then", "otherwise"}
