"""Ciclos entre regras: acusados na carga até o autor confirmar que terminam."""

from devaneio.rules.rule_graph import cycle_errors
from devaneio.schema import Resource, Rule

RESOURCES = {
    "STRESS": Resource(id="STRESS", name="Estresse", max=10),
    "SEGREDO": Resource(id="SEGREDO", name="Segredo", max=3, visible_to="host"),
}


def rule(rule_id, on, *effects, ack=None) -> Rule:
    data = {"id": rule_id, "name": rule_id, "on": on, "do": list(effects)}
    if ack is not None:
        data["cycle_ack"] = {"cycle": ack, "reason": "termina"}
    return Rule.model_validate(data)


def raise_(resource="STRESS"):
    return {"effect": "change_resource", "target": "actor", "resource": resource, "by": "1"}


ON_STRESS = {"event": "resource_changed", "resource": "STRESS"}


def test_a_rule_that_fires_itself_is_a_cycle():
    estafa = rule("estafa", ON_STRESS, raise_())
    assert cycle_errors([estafa], RESOURCES) == [
        "regras em ciclo, a regra 'estafa' dispara a si mesma. Mude uma delas ou confirme que o "
        "ciclo termina em cycle_ack de uma delas, com cycle ['estafa'] e o motivo"
    ]


def test_confirming_the_cycle_clears_it():
    estafa = rule("estafa", ON_STRESS, raise_(), ack=["estafa"])
    assert cycle_errors([estafa], RESOURCES) == []


def test_a_two_rule_cycle_names_the_path_and_needs_one_ack_for_both():
    a = rule("a", {"event": "damage"}, {"effect": "heal", "target": "actor", "amount": "1"})
    b = rule("b", {"event": "heal"}, {"effect": "damage", "target": "actor", "amount": "1"})
    errors = cycle_errors([a, b], RESOURCES)
    assert len(errors) == 1
    assert "'a' dispara 'b' e 'b' dispara 'a'" in errors[0]
    assert "cycle ['a', 'b']" in errors[0]
    acked = rule(
        "b",
        {"event": "heal"},
        {"effect": "damage", "target": "actor", "amount": "1"},
        ack=["b", "a"],
    )
    assert cycle_errors([a, acked], RESOURCES) == []


def test_an_ack_for_another_cycle_does_not_count_and_a_stale_one_is_reported():
    a = rule("a", ON_STRESS, raise_(), ack=["a", "b"])
    errors = cycle_errors([a], RESOURCES)
    assert errors[0].startswith("regras em ciclo, a regra 'a' dispara a si mesma")
    assert errors[1] == (
        "regra 'a': cycle_ack confirma o ciclo ['a', 'b'], que não existe mais; tire a confirmação "
        "ou confira o ciclo"
    )


def test_filters_that_do_not_match_break_the_cycle():
    other = rule("x", {"event": "resource_changed", "resource": "MANA"}, raise_())
    beat = rule(
        "y",
        {"event": "beat_done", "beat_id": "fim"},
        {"effect": "complete_beat", "beat_id": "inicio"},
    )
    fact = rule("z", {"event": "reveal", "fact_id": "a"}, {"effect": "reveal_fact", "fact_id": "b"})
    item = rule(
        "w",
        {"event": "item_lost", "item": "tocha"},
        {"effect": "give_item", "target": "actor", "item": "tocha"},
    )
    assert cycle_errors([other, beat, fact, item], RESOURCES) == []


def test_matching_beat_fact_and_item_filters_close_the_cycle():
    beat = rule("y", {"event": "beat_done"}, {"effect": "complete_beat", "beat_id": "inicio"})
    fact = rule("z", {"event": "reveal", "fact_id": "a"}, {"effect": "reveal_fact", "fact_id": "a"})
    item = rule(
        "w",
        {"event": "item_gained", "item": "tocha"},
        {"effect": "give_item", "target": "actor", "item": "tocha"},
    )
    assert len(cycle_errors([beat, fact, item], RESOURCES)) == 3


def test_a_private_resource_change_fires_no_rule():
    hidden = rule("s", {"event": "resource_changed"}, raise_("SEGREDO"))
    assert cycle_errors([hidden], RESOURCES) == []


def test_only_limits_to_cycles_with_those_rules():
    system = rule("sistema", ON_STRESS, raise_())
    campaign = rule("campanha", {"event": "turn_end"}, raise_())
    assert cycle_errors([system, campaign], RESOURCES, only=frozenset({"campanha"})) == []


def test_a_three_rule_cycle_and_a_separate_pair_are_each_reported():
    # a → b → c → a por dano, cura e Estresse; x ↔ y por itens, e x também leva a c.
    a = rule("a", {"event": "damage"}, {"effect": "heal", "target": "actor", "amount": "1"})
    b = rule("b", {"event": "heal"}, raise_())
    c = rule("c", ON_STRESS, {"effect": "damage", "target": "actor", "amount": "1"})
    x = rule(
        "x",
        {"event": "item_gained", "item": "tocha"},
        {"effect": "give_item", "target": "actor", "item": "corda"},
        raise_(),
    )
    y = rule(
        "y",
        {"event": "item_gained", "item": "corda"},
        {"effect": "give_item", "target": "actor", "item": "tocha"},
    )
    lone = rule("solta", {"event": "turn_end"}, raise_())  # leva ao ciclo, mas não está nele
    errors = cycle_errors([a, b, c, x, y, lone], RESOURCES)
    assert len(errors) == 2
    assert "cycle ['a', 'b', 'c']" in errors[0]
    assert "cycle ['x', 'y']" in errors[1]
    assert "'solta'" not in " ".join(errors)


def test_a_three_rule_cycle_is_cleared_only_by_an_ack_with_all_three():
    a = rule("a", {"event": "damage"}, {"effect": "heal", "target": "actor", "amount": "1"})
    b = rule("b", {"event": "heal"}, raise_(), ack=["c", "a", "b"])
    c = rule("c", ON_STRESS, {"effect": "damage", "target": "actor", "amount": "1"})
    assert cycle_errors([a, b, c], RESOURCES) == []
    partial = rule("b", {"event": "heal"}, raise_(), ack=["a", "b"])
    errors = cycle_errors([a, partial, c], RESOURCES)
    assert len(errors) == 2
    assert "cycle ['a', 'b', 'c']" in errors[0]
    assert "confirma o ciclo ['a', 'b'], que não existe mais" in errors[1]


def test_a_component_of_three_or_more_lists_the_rules_without_a_false_path():
    a = rule(
        "a",
        {"event": "damage"},
        {"effect": "heal", "target": "actor", "amount": "1"},
        {"effect": "give_item", "target": "actor", "item": "x"},
    )
    b = rule("b", {"event": "heal"}, {"effect": "damage", "target": "actor", "amount": "1"})
    c = rule("c", {"event": "item_gained"}, {"effect": "damage", "target": "actor", "amount": "1"})
    (error,) = cycle_errors([a, b, c], RESOURCES)
    assert "estas regras se disparam entre si: 'a', 'b', 'c'" in error
    assert "→" not in error
