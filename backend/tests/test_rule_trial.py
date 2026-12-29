"""Testar uma regra sem mesa: a situação de exemplo, o evento do gatilho e o que o motor de verdade responde."""

import copy
import json

import pytest

from devaneio.game import RuleTrial, UnknownRuleError, execute, new_game, try_rule
from devaneio.rules import RuleSystem
from devaneio.schema import Campaign

STRESS = {"id": "STRESS", "name": "Estresse", "max": 6}
MANA = {"id": "MANA", "name": "Mana", "max": 5, "default": 5}
UP = {"event": "resource_changed", "resource": "STRESS", "direction": "up"}
TO_WOODS = {"event": "move", "to_location_id": "floresta"}


def gain(by="1", target="each_character", **extra):
    return {
        "effect": "change_resource",
        "target": target,
        "resource": "STRESS",
        "by": by,
        **extra,
    }


def at_least(value, who="any_character", resource="STRESS", **extra):
    return {"kind": "resource_at_least", "who": who, "resource": resource, "value": value, **extra}


def rule(rule_id, on, *effects, when=(), otherwise=()):
    return {
        "id": rule_id,
        "name": rule_id.capitalize(),
        "on": on,
        "when": list(when),
        "do": list(effects) or [gain()],
        "otherwise": list(otherwise),
    }


@pytest.fixture
def attempt(campaign_data, rules_data):
    """Testa a primeira regra dada, na campanha de exemplo com Estresse e Mana."""

    def run(*rules, adjust=None, seed=0, change=None, system=None, tested=0) -> RuleTrial:
        campaign_data["resources"] = [dict(STRESS), dict(MANA)]
        campaign_data["rules"] = list(rules)
        if change:
            change(campaign_data)
        campaign = Campaign.model_validate(campaign_data)
        ruleset = RuleSystem.model_validate({**rules_data, **(system or {})})
        before = copy.deepcopy(campaign)
        trial = try_rule(campaign, ruleset, rules[tested]["id"], adjust=adjust or {}, seed=seed)
        assert campaign == before
        return trial

    return run


def knob(trial, knob_id):
    return next(k for k in trial.knobs if k.id == knob_id)


def test_a_rule_without_conditions_fires_and_has_nothing_to_adjust(attempt):
    trial = attempt(rule("medo", TO_WOODS))
    assert trial.trigger == "Quando o grupo for para Floresta Cinzenta"
    assert trial.event == "O grupo vai de Vila de Pedra Alta para Floresta Cinzenta."
    assert trial.knobs == ()
    assert trial.problem is None
    assert trial.outcome.ran == "then"
    assert trial.outcome.conditions == ()
    assert trial.outcome.changes == ("Estresse de Personagem de exemplo: 0 → 1 (+1)",)
    assert trial.outcome.rolled is False


def test_a_condition_that_fails_says_what_was_found(attempt):
    trial = attempt(rule("medo", TO_WOODS, when=[at_least(3)]))
    assert trial.outcome.ran == "none"
    assert trial.outcome.changes == ()
    (condition,) = trial.outcome.conditions
    assert condition.text == "Algum personagem tiver Estresse de pelo menos 3"
    assert condition.found == "está em 0"
    assert condition.holds is False


def test_the_situation_offers_only_what_the_rule_asks_and_an_adjustment_counts(attempt):
    medo = rule("medo", TO_WOODS, when=[at_least(3)])
    stress = knob(attempt(medo), "resource:character:STRESS")
    assert [k.id for k in attempt(medo).knobs] == ["resource:character:STRESS"]
    assert (stress.label, stress.min, stress.max, stress.value) == (
        "Estresse do personagem",
        0,
        6,
        0,
    )
    trial = attempt(medo, adjust={"resource:character:STRESS": 3})
    assert trial.outcome.ran == "then"
    assert trial.outcome.conditions[0].found == "está em 3"
    assert knob(trial, "resource:character:STRESS").value == 3


def test_a_group_shows_each_condition_inside_it(attempt):
    down = {"kind": "not", "condition": {"kind": "npc_down", "npc_id": "ferreiro"}}
    either = {"kind": "any", "of": [at_least(3), down]}
    trial = attempt(rule("medo", TO_WOODS, when=[either]))
    (group,) = trial.outcome.conditions
    assert group.text == "Ao menos uma destas valer"
    assert group.holds is True
    assert group.found == ""
    assert [(c.text, c.found, c.holds) for c in group.inner] == [
        ("Algum personagem tiver Estresse de pelo menos 3", "está em 0", False),
        ("Bram não tiver caído", "está de pé", True),
    ]
    fallen = attempt(rule("medo", TO_WOODS, when=[either]), adjust={"npc_down:ferreiro": "yes"})
    assert fallen.outcome.ran == "none"
    assert fallen.outcome.conditions[0].inner[1].found == "está caído"


def test_a_negated_group_keeps_the_verdict_of_the_whole_and_of_each_part(attempt):
    neither = {"kind": "not", "condition": {"kind": "any", "of": [at_least(3)]}}
    (group,) = attempt(rule("medo", TO_WOODS, when=[neither])).outcome.conditions
    assert group.text == "Nenhuma destas valer"
    assert group.holds is True
    assert group.inner[0].holds is False


def test_the_otherwise_branch_is_told_apart(attempt):
    trial = attempt(rule("medo", TO_WOODS, when=[at_least(3)], otherwise=[gain("2")]))
    assert trial.outcome.ran == "otherwise"
    assert trial.outcome.changes == ("Estresse de Personagem de exemplo: 0 → 2 (+2)",)


def test_other_rules_run_as_at_the_table_and_are_listed_apart(attempt):
    trial = attempt(
        rule("medo", TO_WOODS),
        rule("eco", UP, {"effect": "reveal_fact", "fact_id": "ferreiro-segredo"}),
        rule("calada", TO_WOODS, when=[at_least(6)]),
    )
    (other,) = trial.outcome.others
    assert (other.id, other.name) == ("eco", "Eco")
    assert other.changes == ("Revelado: Bram conhece o caminho secreto para o altar.",)
    assert trial.outcome.changes == ("Estresse de Personagem de exemplo: 0 → 1 (+1)",)


def test_what_the_story_does_next_is_not_blamed_on_the_rule(attempt):
    trial = attempt(rule("medo", {"event": "move", "to_location_id": "ruinas"}))
    assert trial.outcome.changes == ("Estresse de Personagem de exemplo: 0 → 1 (+1)",)
    assert "Marco ativado: A pista nas ruínas." in trial.outcome.story


def test_dice_repeat_with_the_same_seed_and_only_then_offer_another_roll(attempt):
    hurt = {"effect": "damage", "target": "each_character", "amount": "1d6"}
    results = {seed: attempt(rule("dor", TO_WOODS, hurt), seed=seed) for seed in range(12)}
    assert results[0].outcome.rolled is True
    assert results[0] == attempt(rule("dor", TO_WOODS, hurt), seed=0)
    assert len({r.outcome.changes for r in results.values()}) > 1


def test_a_resource_trigger_asks_for_the_value_after_the_change(attempt):
    limit = rule("limite", UP, gain("-3", target="actor"), when=[at_least(3, who="actor")])
    trial = attempt(limit)
    stress = knob(trial, "resource:character:STRESS")
    assert (stress.label, stress.min, stress.max, stress.value) == (
        "Estresse do personagem, depois de subir",
        1,
        6,
        1,
    )
    fired = attempt(limit, adjust={"resource:character:STRESS": 3})
    assert fired.event == "Estresse de Personagem de exemplo: 2 → 3 (+1)"
    assert fired.outcome.ran == "then"


def test_the_actor_may_be_an_npc_when_the_rule_cares_about_who(attempt):
    limit = rule("limite", UP, gain("-3", target="actor"), when=[at_least(3, who="actor")])
    who = knob(attempt(limit), "actor")
    assert who.value == "character"
    assert [o.label for o in who.options] == ["Personagem de exemplo", "Bram", "Irmão Vael"]
    trial = attempt(limit, adjust={"actor": "npc:ferreiro", "resource:npc:ferreiro:STRESS": 4})
    assert trial.event == "Estresse de Bram: 3 → 4 (+1)"
    assert trial.outcome.changes == ("Estresse de Bram: 4 → 1 (-3)",)


def test_the_blow_that_drops_an_npc_can_be_the_event(attempt):
    fall = rule(
        "queda",
        {"event": "damage"},
        gain(),
        gain(target="actor"),
        when=[{"kind": "npc_down", "npc_id": "sacerdote"}],
    )
    trial = attempt(fall, adjust={"actor": "npc:sacerdote", "npc_down:sacerdote": "yes"})
    assert trial.problem is None
    assert trial.outcome.ran == "then"


@pytest.mark.parametrize(
    ("trigger", "event"),
    [
        ({"event": "move"}, "O grupo vai de Vila de Pedra Alta para Floresta Cinzenta."),
        (
            {"event": "move", "from_location_id": "ruinas"},
            "O grupo vai de Ruínas do Templo para Floresta Cinzenta.",
        ),
        (
            {"event": "check", "skill_id": "lutar", "passed": False},
            "Personagem de exemplo falha num teste de Lutar.",
        ),
        ({"event": "check"}, "Personagem de exemplo passa num teste de Lutar."),
        ({"event": "damage"}, "Personagem de exemplo sofre 1 de dano (teste)"),
        ({"event": "heal"}, "Personagem de exemplo recupera 1 de vida (teste)"),
        ({"event": "resource_changed"}, "Estresse de Personagem de exemplo: 0 → 1 (+1)"),
        (
            {"event": "resource_changed", "resource": "MANA", "direction": "down"},
            "Mana de Personagem de exemplo: 5 → 4 (-1)",
        ),
        (
            {"event": "resource_changed", "resource": "MANA", "direction": "up"},
            "Mana de Personagem de exemplo: 4 → 5 (+1)",
        ),
        ({"event": "turn_end"}, "Fim do turno 0"),
        ({"event": "beat_activated", "beat_id": "confronto"}, "Marco ativado: Confronto"),
        ({"event": "beat_done", "beat_id": "chegada"}, "Marco concluído: Chegada à vila."),
        ({"event": "beat_failed"}, "Marco falhou: Chegada à vila."),
        ({"event": "reveal"}, "Revelado: Bram conhece"),
        ({"event": "item_gained", "item": "tocha"}, "Personagem de exemplo recebe tocha"),
        ({"event": "item_lost"}, "Personagem de exemplo perde "),
    ],
)
def test_every_trigger_gets_an_event_that_the_rule_hears(attempt, trigger, event):
    trial = attempt(rule("ouvinte", trigger))
    assert trial.problem is None
    assert trial.event.startswith(event)
    assert trial.outcome.ran == "then"


TALK = {"event": "talk", "npc_id": "ferreiro", "topic_id": "oficio", "passed": True}


def with_topic(npc=0, **over):
    """Dá ao NPC um assunto para conversar."""
    topic = {"id": "oficio", "label": "O ofício", "text": "Trabalho o ferro.", **over}
    return lambda data: data["npcs"][npc].update(talk={"topics": [topic]})


def test_a_talk_trigger_gets_a_conversation_about_the_topic(attempt):
    trial = attempt(rule("conversa", TALK), change=with_topic())
    assert trial.event == "Personagem de exemplo fala com Bram sobre O ofício."
    assert trial.outcome.ran == "then"


@pytest.mark.parametrize(
    ("trigger", "change", "problem"),
    [
        (
            {"event": "move", "from_location_id": "vila", "to_location_id": "ruinas"},
            None,
            "Nenhum caminho leva de Vila de Pedra Alta a Ruínas do Templo.",
        ),
        ({"event": "talk"}, None, "Nenhum NPC desta campanha tem assunto para conversar."),
        (
            {"event": "talk", "npc_id": "ferreiro"},
            None,
            "Esse NPC não tem assunto para conversar.",
        ),
        (
            {"event": "move"},
            lambda data: [place.update(connections=[]) for place in data["locations"]],
            "Nenhum local desta campanha tem caminho para outro.",
        ),
        (
            {"event": "move", "to_location_id": "ruinas"},
            lambda data: [place.update(connections=[]) for place in data["locations"]],
            "Nenhum caminho leva a Ruínas do Templo.",
        ),
        (
            {"event": "move", "from_location_id": "ruinas"},
            lambda data: [place.update(connections=[]) for place in data["locations"]],
            "Nenhum caminho sai de Ruínas do Templo.",
        ),
        (
            {"event": "resource_changed"},
            lambda data: [r.update(visible_to="host") for r in data["resources"]],
            "Nenhum recurso que todos veem pode mudar aqui, e só esses disparam regras.",
        ),
        (
            {"event": "reveal"},
            lambda data: data.update(facts=[]),
            "Esta campanha não tem nenhum fato.",
        ),
    ],
)
def test_an_event_that_cannot_happen_is_explained(attempt, trigger, change, problem):
    trial = attempt(rule("presa", trigger), change=change)
    assert trial.problem == problem
    assert trial.outcome is None
    assert trial.event is None


def test_the_turn_and_the_beats_are_adjusted(attempt):
    late = {"kind": "turn_at_least", "turn": 5}
    done = {"kind": "beat_done", "beat_id": "pista"}
    tarde = rule("tarde", TO_WOODS, when=[late, done])
    early = attempt(tarde)
    assert [c.found for c in early.outcome.conditions] == ["está no turno 0", "não começou"]
    trial = attempt(tarde, adjust={"turn": 5, "beat:pista": "done"})
    assert trial.outcome.ran == "then"
    assert [c.found for c in trial.outcome.conditions] == ["está no turno 5", "está concluído"]


def test_at_the_end_of_a_turn_the_rule_sees_the_turn_that_begins(attempt):
    late = rule("tarde", {"event": "turn_end"}, when=[{"kind": "turn_at_least", "turn": 5}])
    assert knob(attempt(late), "turn").min == 1
    trial = attempt(late, adjust={"turn": 5})
    assert trial.event == "Fim do turno 4"
    assert trial.outcome.ran == "then"


@pytest.mark.parametrize("place", [None, "ruinas"])
def test_a_check_passed_before_is_adjusted(attempt, place):
    passed = {"kind": "check_passed", "skill_id": "investigar", "location_id": place}
    prova = rule("prova", TO_WOODS, when=[passed])
    trial = attempt(prova)
    assert trial.outcome.conditions[0].found == "ninguém passou"
    (only,) = trial.knobs
    trial = attempt(prova, adjust={only.id: "yes"})
    assert trial.outcome.ran == "then"
    assert trial.outcome.conditions[0].found == "alguém passou"


def test_the_place_is_adjusted_only_when_the_trigger_leaves_it_open(attempt):
    here = {"kind": "at_location", "location_id": "ruinas"}
    fixed = attempt(rule("medo", TO_WOODS, when=[here]))
    assert fixed.knobs == ()
    assert fixed.outcome.conditions[0].found == "está em Floresta Cinzenta"
    free = rule("medo", {"event": "damage"}, when=[here])
    assert knob(attempt(free), "location").value == "vila"
    assert attempt(free, adjust={"location": "ruinas"}).outcome.ran == "then"
    moving = rule("medo", {"event": "move"}, when=[here])
    trial = attempt(moving, adjust={"location": "ruinas"})
    assert trial.event == "O grupo vai de Floresta Cinzenta para Ruínas do Templo."
    assert trial.outcome.ran == "then"


def test_a_beat_the_opening_or_the_story_finished_can_be_set_back(attempt):
    done = {"kind": "beat_done", "beat_id": "chegada"}
    trial = attempt(
        rule("volta", TO_WOODS, when=[done]),
        adjust={"beat:chegada": "active"},
        change=lambda data: data["beats"][0].update(
            complete_when=[{"kind": "at_location", "location_id": "vila"}]
        ),
    )
    assert trial.outcome.ran == "none"
    assert trial.outcome.conditions[0].found == "está em andamento"


def test_the_beat_of_the_trigger_is_not_adjusted(attempt):
    done = {"kind": "beat_done", "beat_id": "pista"}
    trial = attempt(rule("fim", {"event": "beat_done", "beat_id": "pista"}, when=[done]))
    assert trial.knobs == ()
    assert trial.outcome.ran == "then"


def test_an_npc_resource_is_adjusted(attempt):
    calm = rule("calma", TO_WOODS, when=[at_least(2, who="npc", npc_id="ferreiro")])
    assert knob(attempt(calm), "resource:npc:ferreiro:STRESS").label == "Estresse de Bram"
    trial = attempt(calm, adjust={"resource:npc:ferreiro:STRESS": 2})
    assert trial.outcome.ran == "then"


def test_stale_wrong_or_excessive_adjustments_do_no_harm(attempt):
    medo = rule("medo", TO_WOODS, when=[at_least(3)])
    stale = attempt(medo, adjust={"npc_down:quem": "yes", "resource:character:STRESS": "muito"})
    assert stale == attempt(medo)
    high = attempt(medo, adjust={"resource:character:STRESS": 999})
    assert knob(high, "resource:character:STRESS").value == 6


def test_a_rule_that_is_not_in_the_campaign_is_refused(campaign, rules):
    with pytest.raises(UnknownRuleError, match="'fantasma'"):
        try_rule(campaign, rules, "fantasma", adjust={}, seed=0)


def test_a_rule_the_cascade_never_reaches_is_explained(attempt):
    crowd = [
        rule(f"antes-{i}", TO_WOODS, gain(target="npc", npc_id="ferreiro")) for i in range(101)
    ]
    trial = attempt(*crowd, rule("ultima", TO_WOODS), tested=-1)
    assert trial.problem == "As outras regras passaram do limite de uma ação antes de chegar nesta."
    assert trial.outcome is None


def test_a_system_that_cannot_start_a_table_is_explained(attempt):
    trial = attempt(rule("medo", TO_WOODS), system={"max_hp": "FOR - 99"})
    assert trial.problem == "A campanha não consegue começar com este sistema de regras."


def test_an_event_the_situation_forbids_is_explained_and_can_still_be_adjusted(attempt):
    cure = rule(
        "cura",
        {"event": "heal"},
        gain(target="actor"),
        when=[{"kind": "npc_down", "npc_id": "ferreiro"}],
    )
    trial = attempt(cure, adjust={"actor": "npc:ferreiro", "npc_down:ferreiro": "yes"})
    assert trial.problem == "Esse evento não acontece nesta situação."
    assert [k.id for k in trial.knobs] == ["actor", "npc_down:ferreiro"]


# --- o teste não promete o que a mesa recusa ------------------------------------------------


def passed(skill="investigar", place=None):
    return {"kind": "check_passed", "skill_id": skill, "location_id": place}


def test_a_check_passed_at_the_very_destination_counts(attempt):
    trial = attempt(
        rule("volta", TO_WOODS, when=[passed(place="floresta")]),
        adjust={"check_passed:investigar:floresta": "yes"},
    )
    assert trial.outcome.conditions[0].found == "alguém passou"
    assert trial.outcome.ran == "then"


def test_a_check_passed_anywhere_does_not_contradict_the_place_said_to_have_none(attempt):
    nowhere_here = {"kind": "not", "condition": passed(place="vila")}
    trial = attempt(
        rule("fora", {"event": "damage"}, when=[passed(), nowhere_here]),
        adjust={"check_passed:investigar": "yes"},
    )
    assert [c.found for c in trial.outcome.conditions] == ["alguém passou", "ninguém passou"]
    assert trial.outcome.ran == "then"


@pytest.mark.parametrize(
    ("condition", "adjust"),
    [
        ({"kind": "npc_down", "npc_id": "ferreiro"}, {"npc_down:ferreiro": "yes"}),
        ({"kind": "at_location", "location_id": "ruinas"}, {"location": "ruinas"}),
    ],
)
def test_nobody_talks_to_an_npc_that_is_down_or_elsewhere(attempt, condition, adjust):
    trial = attempt(rule("conversa", TALK, when=[condition]), adjust=adjust, change=with_topic())
    assert trial.outcome is None
    assert trial.problem.startswith("Esse assunto não está aberto nesta situação")


def test_what_opens_the_topic_is_adjusted_too(attempt):
    closed = with_topic(when=[{"kind": "turn_at_least", "turn": 9}])
    trial = attempt(rule("conversa", TALK), change=closed)
    assert trial.problem.startswith("Esse assunto não está aberto nesta situação")
    assert knob(trial, "turn").value == 0
    assert attempt(rule("conversa", TALK), adjust={"turn": 9}, change=closed).outcome.ran == "then"


def test_a_hostile_npc_is_calm_enough_for_the_talk_the_trigger_asks(attempt):
    on = {"event": "talk", "npc_id": "sacerdote"}
    assert attempt(rule("conversa", on), change=with_topic(npc=1)).outcome.ran == "then"


def test_the_check_of_a_topic_is_heard_by_other_rules(attempt):
    hard = with_topic(
        check={"skill": "persuadir", "difficulty": "normal"}, text_fail="Ele se cala."
    )
    trial = attempt(rule("conversa", TALK), rule("prova", {"event": "check"}), change=hard)
    assert trial.event == "Personagem de exemplo fala com Bram sobre O ofício."
    assert [o.id for o in trial.outcome.others] == ["prova"]


def test_a_fallen_npc_does_not_take_a_check(attempt):
    trial = attempt(
        rule(
            "prova",
            {"event": "check"},
            gain(target="actor"),
            when=[{"kind": "npc_down", "npc_id": "ferreiro"}],
        ),
        adjust={"actor": "npc:ferreiro", "npc_down:ferreiro": "yes"},
    )
    assert trial.problem == "Esse evento não acontece nesta situação."


def test_a_beat_with_the_id_of_the_revealed_fact_is_still_adjusted(attempt):
    trial = attempt(
        rule(
            "revelado",
            {"event": "reveal", "fact_id": "pista"},
            when=[{"kind": "beat_done", "beat_id": "pista"}],
        ),
        adjust={"beat:pista": "done"},
        change=lambda data: data["facts"][0].update(id="pista"),
    )
    assert trial.outcome.ran == "then"


def test_a_beat_the_event_requires_is_not_adjusted(attempt):
    trial = attempt(
        rule(
            "confronto",
            {"event": "beat_activated", "beat_id": "confronto"},
            when=[{"kind": "beat_done", "beat_id": "pista"}],
        )
    )
    assert trial.knobs == ()
    assert trial.outcome.conditions[0].found == "está concluído"


def test_the_turn_reaches_the_latest_one_the_rule_asks(attempt):
    turns = [{"kind": "turn_at_least", "turn": turn} for turn in (5, 50)]
    assert attempt(rule("tarde", TO_WOODS, when=turns), adjust={"turn": 50}).outcome.ran == "then"


def test_a_change_without_direction_may_go_down(attempt):
    calm = {"kind": "resource_at_most", "who": "any_character", "resource": "STRESS", "value": 0}
    on = {"event": "resource_changed", "resource": "STRESS"}
    trial = attempt(rule("calma", on, when=[calm]), adjust={"direction": "down"})
    assert trial.event == "Estresse de Personagem de exemplo: 1 → 0 (-1)"
    assert trial.outcome.ran == "then"


def test_a_second_run_of_the_same_rule_is_listed_apart(attempt):
    echo = rule("eco", {"event": "resource_changed"}, gain(target="npc", npc_id="ferreiro"))
    trial = attempt(echo)
    assert [o.id for o in trial.outcome.others] == ["eco"]


# --- o que o teste diz é o que a mesa faz ----------------------------------------------------


@pytest.mark.parametrize(("stress", "ran"), [(3, "then"), (2, "otherwise")])
def test_the_trial_of_a_move_tells_what_the_same_move_does_in_a_game(
    attempt, campaign_data, tmp_path, stress, ran
):
    hurt = {"effect": "damage", "target": "each_character", "amount": "1d6"}
    torch = {"effect": "give_item", "target": "each_character", "item": "tocha"}
    fallen = {"kind": "npc_down", "npc_id": "ferreiro"}
    trial = attempt(
        rule(
            "medo",
            {"event": "move", "to_location_id": "ruinas"},
            hurt,
            torch,
            when=[at_least(3), fallen],
            otherwise=[torch, gain("1d4")],
        ),
        rule("eco", {"event": "item_gained"}, gain(target="npc", npc_id="sacerdote")),
        adjust={"resource:character:STRESS": stress, "npc_down:ferreiro": "yes"},
        seed=7,
    )

    path = tmp_path / "campanha.json"
    path.write_text(json.dumps(campaign_data), encoding="utf-8")
    session = new_game(path, tmp_path / "partida.json", seed=7)
    setup = (f"definir aria STRESS {stress}", "ferir ferreiro 99", "ir floresta")
    for line in ('entrar aria "Personagem de exemplo"', *setup):
        session, _ = execute(session, line)
    before = len(session.state.events)
    session, _ = execute(session, "ir ruinas")

    outcome = trial.outcome
    (echo,) = outcome.others
    assert outcome.ran == ran
    assert outcome.story == ("Marco ativado: A pista nas ruínas.",)
    told = [trial.event, *outcome.changes, *echo.changes, *outcome.story]
    assert told == [e.text for e in session.state.events[before:]]


@pytest.mark.parametrize(
    ("trigger", "story"),
    [
        ({"event": "move", "to_location_id": "floresta"}, ("Marco ativado: A pista nas ruínas.",)),
        ({"event": "turn_end"}, ()),
    ],
)
def test_when_no_rule_changes_anything_the_story_goes_on_except_at_the_end_of_a_turn(
    attempt, trigger, story
):
    there = {"kind": "at_location", "location_id": "floresta"}
    late = {"kind": "turn_at_least", "turn": 1}
    trial = attempt(
        rule("calada", trigger, when=[at_least(6)]),
        change=lambda data: data["beats"][1].update(
            activate_when=[{"kind": "any", "of": [there, late]}]
        ),
    )
    assert trial.outcome.ran == "none"
    assert trial.outcome.story == story


def test_what_the_situation_had_already_caused_is_not_told_as_new(attempt):
    here = {"kind": "at_location", "location_id": "ruinas"}
    trial = attempt(rule("dor", {"event": "damage"}, when=[here]), adjust={"location": "ruinas"})
    assert trial.outcome.ran == "then"
    assert trial.outcome.story == ()


def test_a_rule_that_only_runs_later_in_the_cascade_is_told_by_that_run(attempt):
    trial = attempt(rule("limite", UP, when=[at_least(2)]), rule("empurra", UP))
    assert trial.event == "Estresse de Personagem de exemplo: 0 → 1 (+1)"
    assert trial.outcome.ran == "then"
    assert trial.outcome.conditions[0].found == "está em 2"
    assert trial.outcome.changes == ("Estresse de Personagem de exemplo: 2 → 3 (+1)",)


# --- fato, item, humor, o ponto do marco e atributo ------------------------------------------

HOSTILE = {"kind": "npc_hostile", "npc_id": "ferreiro"}
KNOWN = {"kind": "fact_revealed", "fact_id": "ferreiro-segredo"}
ROPE = {"kind": "carries_item", "who": "any_character", "item": "Corda"}
STRONG = {"kind": "attribute_at_least", "who": "any_character", "attribute": "FOR", "value": 3}


def labels(asked):
    return asked.label, [o.label for o in asked.options]


@pytest.mark.parametrize(
    ("condition", "knob_id", "shown", "found"),
    [
        (
            HOSTILE,
            "npc_hostile:ferreiro",
            ("Humor de Bram", ["Não hostil", "Hostil"]),
            ("não está hostil", "yes", "está hostil"),
        ),
        (
            KNOWN,
            "fact:ferreiro-segredo",
            ("Fato: Bram conhece o caminho secreto para o altar.", ["Oculto", "Revelado"]),
            ("está oculto", "yes", "já foi revelado"),
        ),
        (
            ROPE,
            "item:Corda",
            ("Corda", ["O personagem não carrega", "O personagem carrega"]),
            ("ninguém carrega", "yes", "alguém carrega"),
        ),
        (
            {"kind": "beat_failed", "beat_id": "pista"},
            "beat:pista",
            (
                "Marco: A pista nas ruínas",
                ["Não começou", "Em andamento", "Concluído", "Falhou"],
            ),
            ("não começou", "failed", "falhou"),
        ),
    ],
)
def test_each_new_condition_has_its_choice(attempt, condition, knob_id, shown, found):
    before, value, after = found
    asks = rule("olha", TO_WOODS, when=[condition])
    first = attempt(asks)
    assert labels(knob(first, knob_id)) == shown
    assert first.outcome.ran == "none"
    assert first.outcome.conditions[0].found == before
    trial = attempt(asks, adjust={knob_id: value})
    assert trial.outcome.ran == "then"
    assert trial.outcome.conditions[0].found == after


def test_an_attribute_is_adjusted_within_the_limits_of_the_system(attempt, rules):
    force = next(a for a in rules.attributes if a.id == "FOR")
    asks = rule("forte", TO_WOODS, when=[STRONG])
    asked = knob(attempt(asks), "attribute:FOR")
    assert (asked.label, asked.value, asked.min, asked.max) == (
        "Força do personagem",
        force.default,
        force.min,
        force.max,
    )
    trial = attempt(asks, adjust={"attribute:FOR": 3})
    assert trial.outcome.ran == "then"
    assert trial.outcome.conditions[0].found == "está em 3"


def test_what_the_campaign_starts_with_is_the_starting_value(attempt):
    def change(data):
        data["npcs"][0]["disposition"] = -9
        data["starting_kit"] = ["Corda"]

    trial = attempt(rule("ja", TO_WOODS, when=[HOSTILE, ROPE]), change=change)
    assert [k.value for k in trial.knobs] == ["yes", "yes"]
    assert trial.outcome.ran == "then"
    adjust = {"npc_hostile:ferreiro": "no", "item:Corda": "no"}
    calm = attempt(rule("ja", TO_WOODS, when=[HOSTILE, ROPE]), change=change, adjust=adjust)
    assert [c.holds for c in calm.outcome.conditions] == [False, False]


def test_a_weapon_appears_by_its_name(attempt):
    dagger = {**ROPE, "item": "adaga"}
    assert knob(attempt(rule("arma", TO_WOODS, when=[dagger])), "item:adaga").label == "Adaga"


def test_a_fact_the_story_would_reveal_can_stay_hidden(attempt):
    trial = attempt(
        rule("oculto", TO_WOODS, when=[{"kind": "not", "condition": KNOWN}]),
        adjust={"fact:ferreiro-segredo": "no"},
        change=lambda data: data["facts"][0].update(
            reveal_when=[{"kind": "at_location", "location_id": "vila"}]
        ),
    )
    assert trial.outcome.ran == "then"
    assert trial.outcome.conditions[0].found == "está oculto"


@pytest.mark.parametrize(
    ("trigger", "condition"),
    [
        ({"event": "reveal", "fact_id": "ferreiro-segredo"}, KNOWN),
        ({"event": "item_gained", "item": "Corda"}, ROPE),
        (
            {"event": "beat_activated", "beat_id": "pista"},
            {"kind": "beat_active", "beat_id": "pista"},
        ),
        ({"event": "beat_failed", "beat_id": "pista"}, {"kind": "beat_failed", "beat_id": "pista"}),
    ],
)
def test_what_the_event_itself_decides_is_not_adjusted(attempt, trigger, condition):
    trial = attempt(rule("efeito", trigger, when=[condition]))
    assert trial.knobs == ()
    assert trial.outcome.ran == "then"


@pytest.mark.parametrize(("value", "ran"), [("no", "none"), ("yes", "then")])
def test_losing_an_item_leaves_what_was_chosen(attempt, value, ran):
    lost = rule("sem-corda", {"event": "item_lost", "item": "Corda"}, when=[ROPE])
    assert attempt(lost, adjust={"item:Corda": value}).outcome.ran == ran


def test_losing_the_only_one_starts_without_it(attempt):
    lost = rule("sem-corda", {"event": "item_lost", "item": "Corda"}, when=[ROPE])
    one = attempt(lost, change=lambda data: data.update(starting_kit=["Corda"]))
    assert knob(one, "item:Corda").value == "no"
    two = attempt(lost, change=lambda data: data.update(starting_kit=["Corda", "Corda"]))
    assert knob(two, "item:Corda").value == "yes"


def test_a_calm_talk_never_has_a_hostile_speaker(attempt):
    topic = {"id": "oficio", "label": "O ofício", "text": "Trabalho o ferro."}
    talks = {"event": "talk", "npc_id": "ferreiro", "topic_id": "oficio"}

    def change(data, **extra):
        data["npcs"][0]["talk"] = {"topics": [{**topic, **extra}]}

    calm = attempt(rule("papo", talks, when=[HOSTILE]), change=change)
    assert calm.knobs == ()
    assert calm.outcome.ran == "none"
    truce = attempt(
        rule("papo", talks, when=[HOSTILE]),
        change=lambda data: change(data, parley=True),
        adjust={"npc_hostile:ferreiro": "yes"},
    )
    assert truce.outcome.ran == "then"


@pytest.mark.parametrize(
    ("condition", "found"),
    [
        ({**ROPE, "who": "actor"}, "NPC não carrega itens"),
        ({**STRONG, "who": "actor"}, "o atributo de um NPC não conta"),
    ],
)
def test_items_and_attributes_ask_who_the_event_affects(attempt, condition, found):
    hit = rule("golpe", {"event": "damage"}, when=[condition])
    assert knob(attempt(hit), "actor").value == "character"
    trial = attempt(hit, adjust={"actor": "npc:ferreiro"})
    assert [k.id for k in trial.knobs] == ["actor"]
    assert trial.outcome.ran == "none"
    assert trial.outcome.conditions[0].found == found


@pytest.mark.parametrize(
    ("condition", "knob_id", "value"),
    [
        (KNOWN, "fact:ferreiro-segredo", "yes"),
        ({"kind": "beat_failed", "beat_id": "pista"}, "beat:pista", "failed"),
        (ROPE, "item:Corda", "yes"),
    ],
)
def test_a_topic_that_waits_for_a_new_condition_is_opened_by_its_choice(
    attempt, condition, knob_id, value
):
    talks = rule("conversa", TALK)
    closed = attempt(talks, change=with_topic(when=[condition]))
    assert closed.outcome is None
    assert "não está aberto" in closed.problem
    opened = attempt(talks, change=with_topic(when=[condition]), adjust={knob_id: value})
    assert opened.outcome.ran == "then"
