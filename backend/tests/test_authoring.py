import json
import subprocess
import sys
from datetime import date
from typing import Literal

import pytest
from pydantic import BaseModel, Field, ValidationError

from conftest import CAMPAIGN_PATH
from devaneio.game import check_campaign_data, check_content, explain_validation_error
from devaneio.game.authoring import _CONDITION_KINDS
from devaneio.narration import builtin_pack_dict, lint_pack, load_builtin_pack, load_pack
from devaneio.schema import Campaign


@pytest.fixture
def pack():
    return load_builtin_pack("pt-br")


def findings(campaign_data, rules, pack):
    return [str(f) for f in check_content(Campaign.model_validate(campaign_data), rules, pack)]


def test_the_example_campaign_has_nothing_to_report(campaign, rules, pack):
    assert check_content(campaign, rules, pack) == []


def test_a_check_passed_with_an_unknown_skill_is_an_error(campaign_data, rules, pack):
    campaign_data["facts"][0]["reveal_when"] = [{"kind": "check_passed", "skill_id": "magia"}]
    assert findings(campaign_data, rules, pack) == [
        "erro: fato 'ferreiro-segredo' (condição para revelar): a habilidade 'magia' não existe no "
        "sistema 'default'; a condição nunca vale"
    ]


def test_a_check_passed_with_a_known_skill_is_fine(campaign_data, rules, pack):
    campaign_data["facts"][0]["reveal_when"] = [{"kind": "check_passed", "skill_id": "persuadir"}]
    assert findings(campaign_data, rules, pack) == []


def test_npc_down_without_the_location_warns_for_beats_and_facts(campaign_data, rules, pack):
    campaign_data["beats"][2]["complete_when"] = [{"kind": "npc_down", "npc_id": "sacerdote"}]
    campaign_data["facts"][1]["reveal_when"] = [{"kind": "npc_down", "npc_id": "sacerdote"}]
    got = findings(campaign_data, rules, pack)
    assert len(got) == 2
    assert got[0].startswith(
        "aviso: marco 'confronto' (condição para concluir): depende da queda de Irmão Vael"
    )
    assert "em Ruínas do Templo" in got[0]
    assert got[1].startswith("aviso: fato 'sacerdote-segredo' (condição para revelar):")


def early_rule(*, effect="complete_beat", beat="confronto", when=(), on=None):
    return {
        "id": "cedo",
        "name": "Cedo demais",
        "on": on or {"event": "turn_end"},
        "when": list(when),
        "do": [{"effect": effect, "beat_id": beat}],
    }


@pytest.mark.parametrize("effect", ["complete_beat", "fail_beat", "activate_beat"])
def test_a_rule_that_moves_a_beat_before_its_requirements_warns(campaign_data, rules, pack, effect):
    campaign_data["rules"] = [early_rule(effect=effect)]
    [warning] = findings(campaign_data, rules, pack)
    assert warning.startswith("aviso: regra 'cedo'")
    assert "Confronto com o culto" in warning
    assert "A pista nas ruínas" in warning  # o que o marco exige, pelo nome
    assert "pulado" in warning
    assert "marco estiver concluído" in warning  # a saída, no rótulo da tela do editor


def test_a_rule_that_waits_for_the_requirements_does_not_warn(campaign_data, rules, pack):
    done = {"kind": "beat_done", "beat_id": "pista"}
    campaign_data["rules"] = [early_rule(when=[done])]
    assert findings(campaign_data, rules, pack) == []
    inside_all = {"kind": "all", "of": [{"kind": "turn_at_least", "turn": 1}, done]}
    campaign_data["rules"] = [early_rule(when=[inside_all])]
    assert findings(campaign_data, rules, pack) == []


@pytest.mark.parametrize("kind", ["beat_active", "beat_failed"])
def test_a_beat_that_already_started_had_its_requirements(campaign_data, rules, pack, kind):
    started = {"kind": kind, "beat_id": "confronto"}
    campaign_data["rules"] = [early_rule(when=[started])]
    assert findings(campaign_data, rules, pack) == []
    waits = early_rule(when=[{"kind": "not", "condition": started}])
    campaign_data["rules"] = [{**waits, "otherwise": waits["do"]}]
    assert (
        len(findings(campaign_data, rules, pack)) == 1
    )  # só o "então"; o "senão" sabe que começou


def test_a_requirement_inside_any_or_not_does_not_guarantee_the_beat(campaign_data, rules, pack):
    done = {"kind": "beat_done", "beat_id": "pista"}
    campaign_data["rules"] = [early_rule(when=[{"kind": "not", "condition": done}])]
    assert len(findings(campaign_data, rules, pack)) == 1


def test_a_rule_on_a_beat_without_requirements_or_on_its_own_beat_does_not_warn(
    campaign_data, rules, pack
):
    campaign_data["rules"] = [early_rule(beat="chegada")]  # não exige nada
    assert findings(campaign_data, rules, pack) == []
    own = {"event": "beat_activated", "beat_id": "confronto"}
    campaign_data["rules"] = [early_rule(on=own)]  # dispara quando o próprio marco ativa
    assert findings(campaign_data, rules, pack) == []


def test_npc_down_with_the_location_does_not_warn(campaign_data, rules, pack):
    campaign_data["facts"][1]["reveal_when"] = [
        {"kind": "npc_down", "npc_id": "sacerdote"},
        {"kind": "at_location", "location_id": "ruinas"},
    ]
    assert findings(campaign_data, rules, pack) == []


def test_an_npc_without_a_starting_location_never_warns(campaign_data, rules, pack):
    del campaign_data["npcs"][1]["location_id"]
    campaign_data["facts"][1]["reveal_when"] = [{"kind": "npc_down", "npc_id": "sacerdote"}]
    assert findings(campaign_data, rules, pack) == []


def lint(**rules):
    data = builtin_pack_dict("pt-br")
    data["rules"].update(rules)
    return lint_pack(load_pack(data))


def test_the_builtin_pack_has_no_warnings(pack):
    assert lint_pack(pack) == []


def test_a_variant_the_narrator_does_not_use_warns():
    assert lint(**{"check.sucesso": ["ok"]}) == [
        "regra 'check.sucesso': o narrador não usa a variante 'sucesso' de 'check' "
        "(variantes: critical_failure, failure, success, critical_success); ela nunca dispara"
    ]
    assert "variantes: nenhuma" in lint(**{"move.rapido": ["ok"]})[0]


def test_an_unknown_event_type_with_a_dot_warns():
    (warning,) = lint(**{"chek.success": ["ok"]})
    assert warning.startswith("regra 'chek.success': 'chek' não é um tipo de evento")


def test_an_unreachable_auxiliary_rule_warns_but_a_used_one_does_not():
    assert lint(sobrando=["texto"]) == ["regra auxiliar 'sobrando': nenhuma regra de evento a usa"]
    assert lint(usada=["texto"], **{"move": ["#usada#"]}) == []


def test_an_event_type_without_rules_warns():
    data = builtin_pack_dict("pt-br")
    del data["rules"]["turn_end"]
    del data["rules"]["respiro"]  # auxiliar que só o turn_end usava
    assert lint_pack(load_pack(data)) == [
        "não há regra para o evento 'turn_end': o jogador verá o texto mecânico dele"
    ]


def run_verify(path):
    return subprocess.run(
        [sys.executable, "-m", "devaneio.cli", "verificar", str(path)],
        capture_output=True,
        text=True,
        check=False,
    )


def test_verificar_is_clean_on_the_example():
    result = run_verify(CAMPAIGN_PATH)
    assert result.returncode == 0
    assert "nenhum problema encontrado" in result.stdout


def test_verificar_exits_1_on_an_error_and_0_on_a_warning(tmp_path, campaign_data):
    campaign_data["facts"][0]["reveal_when"] = [{"kind": "check_passed", "skill_id": "magia"}]
    path = tmp_path / "c.json"
    path.write_text(json.dumps(campaign_data), encoding="utf-8")
    bad = run_verify(path)
    assert bad.returncode == 1
    assert "erro: fato 'ferreiro-segredo'" in bad.stdout

    campaign_data["facts"][0]["reveal_when"] = []
    campaign_data["facts"][1]["reveal_when"] = [{"kind": "npc_down", "npc_id": "sacerdote"}]
    path.write_text(json.dumps(campaign_data), encoding="utf-8")
    warned = run_verify(path)
    assert warned.returncode == 0
    assert warned.stdout.startswith("aviso:")


def test_verificar_reports_a_broken_campaign_without_a_traceback(tmp_path, campaign_data):
    campaign_data["rules_id"] = "nao-existe"
    path = tmp_path / "c.json"
    path.write_text(json.dumps(campaign_data), encoding="utf-8")
    result = run_verify(path)
    assert result.returncode == 1
    assert "'nao-existe' não encontrado" in result.stderr
    assert "Traceback" not in result.stderr


def test_replacing_a_valid_variant_does_not_warn():
    assert not [w for w in lint(**{"check.success": ["ok"]}) if "variante" in w]


def test_an_auxiliary_rule_reached_only_through_another_auxiliary_does_not_warn():
    assert lint(fundo=["#folha#"], folha=["texto"], move=["#fundo#"]) == []


def test_findings_of_rules_and_narration_come_together(campaign_data, rules):
    data = builtin_pack_dict("pt-br")
    data["rules"]["sobra"] = ["x"]
    campaign_data["facts"][0]["reveal_when"] = [{"kind": "check_passed", "skill_id": "magia"}]
    first, second = findings(campaign_data, rules, load_pack(data))
    assert first.startswith("erro: fato 'ferreiro-segredo'")
    assert second.startswith("aviso: narração 'pt-br': regra auxiliar 'sobra'")


def test_verificar_reports_a_pack_warning_and_still_exits_0(tmp_path, campaign_data):
    campaign_data["narration_id"] = "meu"
    pack = builtin_pack_dict("pt-br") | {"id": "meu"}
    pack["rules"]["sobra"] = ["x"]
    (tmp_path / "narracoes").mkdir()
    (tmp_path / "narracoes" / "meu.json").write_text(json.dumps(pack), encoding="utf-8")
    path = tmp_path / "c.json"
    path.write_text(json.dumps(campaign_data), encoding="utf-8")
    result = run_verify(path)
    assert result.returncode == 0
    assert "aviso: narração 'meu': regra auxiliar 'sobra'" in result.stdout


# --- explain_validation_error: cada tipo de erro vira uma frase em português ------------


def explained(data):
    with pytest.raises(ValidationError) as caught:
        Campaign.model_validate(data)
    return dict(explain_validation_error(caught.value))


@pytest.fixture
def raw():
    return json.loads(CAMPAIGN_PATH.read_text(encoding="utf-8"))


def test_explain_missing_and_unknown_fields(raw):
    del raw["title"]
    raw["locations"][0]["inventado"] = 1
    out = explained(raw)
    assert out["title"] == "falta preencher 'title'"
    assert out["locations.0.inventado"] == "'inventado' não é um campo conhecido"


def test_explain_text_list_and_block_types(raw):
    raw["title"] = 3
    raw["locations"] = "nada"
    raw["npcs"][0] = 7
    out = explained(raw)
    assert out["title"] == "'title' precisa ser um texto"
    assert out["locations"] == "'locations' precisa ser uma lista"
    assert out["npcs.0"] == "item 1 de 'npcs' precisa ser um bloco de campos"


def test_explain_slug_pattern(raw):
    raw["id"] = "Com Espaço"
    out = explained(raw)
    assert "letras minúsculas sem acento" in out["id"]


def test_explain_unknown_condition_kind_has_no_variant_name_in_the_path(raw):
    raw["beats"][0]["activate_when"] = [{"kind": "invente"}]
    out = explained(raw)
    assert (
        out["beats.0.activate_when.0"] == "item 1 de 'activate_when': tipo de condição desconhecido"
    )


def test_explain_turn_at_least_number_type(raw):
    raw["beats"][0]["activate_when"] = [{"kind": "turn_at_least", "turn": "x"}]
    out = explained(raw)
    assert out["beats.0.activate_when.0.turn"] == "'turn' precisa ser um número inteiro"


def test_explain_list_items_name_the_list_and_the_position(raw):
    raw["locations"][0]["private_notes"] = ["ok", 3]
    raw["locations"][0]["connections"] = [5]
    out = explained(raw)
    assert out["locations.0.private_notes.1"] == "item 2 de 'private_notes' precisa ser um texto"
    assert out["locations.0.connections.0"] == "item 1 de 'connections' precisa ser um texto"


def test_the_condition_kinds_in_error_paths_come_from_the_schema():
    assert {
        "at_location",
        "npc_down",
        "npc_hostile",
        "beat_active",
        "beat_done",
        "beat_failed",
        "fact_revealed",
        "carries_item",
        "attribute_at_least",
        "attribute_at_most",
        "turn_at_least",
        "check_passed",
        "resource_at_least",
        "resource_at_most",
        "any",
        "all",
        "not",
    } == _CONDITION_KINDS


class _Limits(BaseModel):
    low: int = Field(ge=2)
    mode: Literal["a", "b"]
    day: date


def test_explain_minimum_choices_and_unknown_types():
    with pytest.raises(ValidationError) as caught:
        _Limits.model_validate({"low": 0, "mode": "z", "day": "x"})
    out = dict(explain_validation_error(caught.value))
    assert out["low"] == "'low' precisa ser pelo menos 2"
    assert out["mode"] == "'mode' tem um valor que não é aceito"
    # Tipo de erro que não conhecemos: frase genérica, com o que o Pydantic disse.
    assert out["day"].startswith("'day' não está certo (")


def test_explain_root_errors_have_no_quotes():
    with pytest.raises(ValidationError) as caught:
        _Limits.model_validate([])
    assert dict(explain_validation_error(caught.value)) == {
        "": "a campanha precisa ser um bloco de campos"
    }


def test_explain_paths_inside_combined_conditions_drop_the_variant_name(raw):
    raw["beats"][0]["activate_when"] = [
        {"kind": "not", "condition": {"kind": "turn_at_least", "turn": "x"}},
        {"kind": "any", "of": [{"kind": "turn_at_least", "turn": "y"}]},
    ]
    out = explained(raw)
    assert out["beats.0.activate_when.0.condition.turn"] == "'turn' precisa ser um número inteiro"
    assert out["beats.0.activate_when.1.of.0.turn"] == "'turn' precisa ser um número inteiro"


# --- avisos em condições combinadas (decisão 8: só a queda obrigatória, fora de not e de any) ---

DOWN = {"kind": "npc_down", "npc_id": "sacerdote"}
RUINS = {"kind": "at_location", "location_id": "ruinas"}


def test_an_unknown_skill_inside_a_combination_is_still_an_error(campaign_data, rules, pack):
    campaign_data["facts"][0]["reveal_when"] = [
        {
            "kind": "not",
            "condition": {"kind": "any", "of": [{"kind": "check_passed", "skill_id": "magia"}]},
        }
    ]
    assert findings(campaign_data, rules, pack) == [
        "erro: fato 'ferreiro-segredo' (condição para revelar): a habilidade 'magia' não existe no "
        "sistema 'default'; a condição nunca vale"
    ]


@pytest.mark.parametrize(
    ("conditions", "warns"),
    [
        # Num ramo de any a queda não é obrigatória: o local que prende pode estar no mesmo ramo.
        ([{"kind": "any", "of": [DOWN, {"kind": "turn_at_least", "turn": 9}]}], False),
        (
            [
                {
                    "kind": "any",
                    "of": [
                        {"kind": "all", "of": [DOWN, RUINS]},
                        {"kind": "turn_at_least", "turn": 9},
                    ],
                }
            ],
            False,
        ),
        ([{"kind": "all", "of": [DOWN]}], True),
        (
            [{"kind": "all", "of": [{"kind": "all", "of": [DOWN]}]}],
            True,
        ),  # all em all segue obrigatório
        ([{"kind": "all", "of": [DOWN, RUINS]}], False),  # o local obrigatório prende
        ([DOWN, {"kind": "all", "of": [RUINS]}], False),
        (
            [DOWN, {"kind": "any", "of": [RUINS, {"kind": "turn_at_least", "turn": 9}]}],
            True,
        ),  # não obriga
        ([{"kind": "not", "condition": DOWN}], False),  # dentro de not, cala
        ([DOWN, {"kind": "not", "condition": RUINS}], True),  # local negado não prende
    ],
)
def test_npc_down_warning_follows_what_must_hold(campaign_data, rules, pack, conditions, warns):
    campaign_data["facts"][1]["reveal_when"] = conditions
    got = findings(campaign_data, rules, pack)
    assert bool(got) is warns
    if warns:
        assert got == [
            "aviso: fato 'sacerdote-segredo' (condição para revelar): depende da queda de "
            "Irmão Vael sem exigir que o grupo esteja em Ruínas do Templo; se ele cair longe do "
            "grupo, o evento revela o nome dele"
        ]


def test_a_hostility_the_group_cannot_see_warns(campaign_data, rules, pack):
    hostile = {"kind": "npc_hostile", "npc_id": "sacerdote"}
    campaign_data["facts"][1]["reveal_when"] = [hostile]
    assert findings(campaign_data, rules, pack) == [
        "aviso: fato 'sacerdote-segredo' (condição para revelar): olha se Irmão Vael está hostil "
        "sem exigir que o grupo esteja em Ruínas do Templo; se ele mudar de humor longe do grupo, o "
        "marco ou o fato conta isso a todos"
    ]
    campaign_data["facts"][1]["reveal_when"] = [hostile, RUINS]
    assert findings(campaign_data, rules, pack) == []


def test_a_topic_about_the_mood_of_its_own_npc_does_not_warn(campaign_data, rules, pack):
    topic = {
        "id": "tregua",
        "label": "Trégua",
        "text": "Baixem as armas.",
        "parley": True,
        "when": [{"kind": "npc_hostile", "npc_id": "ferreiro"}],
    }
    campaign_data["npcs"][0]["talk"] = {"topics": [topic]}
    assert findings(campaign_data, rules, pack) == []  # só se conversa com quem está presente
    topic["when"] = [{"kind": "npc_hostile", "npc_id": "sacerdote"}]
    assert len(findings(campaign_data, rules, pack)) == 1


def test_explain_the_errors_of_combined_and_resource_conditions(raw):
    deep: dict = {"kind": "turn_at_least", "turn": 1}
    for _ in range(300):
        deep = {"kind": "not", "condition": deep}
    raw["beats"][0]["activate_when"] = [
        {"kind": "any", "of": []},
        {"kind": "resource_at_least", "who": "npc", "resource": "FE", "value": 1},
    ]
    raw["beats"][1]["activate_when"] = [deep]
    out = explained(raw)
    assert out["beats.0.activate_when.0.of"] == "'of' precisa de ao menos 1 item"
    assert out["beats.0.activate_when.1"] == (
        "item 2 de 'activate_when': npc_id vai junto com who = npc, e só com ele"
    )
    assert "condições aninhadas demais" in out.values()


def npc_faith(who: str = "npc") -> dict:
    data = {"kind": "resource_at_least", "who": who, "resource": "FE", "value": 1}
    return {**data, "npc_id": "sacerdote"} if who == "npc" else data


@pytest.mark.parametrize(
    ("conditions", "warns"),
    [
        ([npc_faith()], True),
        ([{"kind": "all", "of": [npc_faith()]}], True),
        ([npc_faith(), RUINS], False),  # o local obrigatório prende
        ([{"kind": "any", "of": [npc_faith(), {"kind": "turn_at_least", "turn": 9}]}], False),
        ([{"kind": "not", "condition": npc_faith()}], False),
        ([npc_faith("any_character")], False),  # recurso de personagem não tem local de NPC
    ],
)
def test_npc_resource_warning_follows_what_must_hold(campaign_data, rules, pack, conditions, warns):
    campaign_data["facts"][1]["reveal_when"] = conditions
    got = findings(campaign_data, rules, pack)
    assert bool(got) is warns
    if warns:
        assert got == [
            "aviso: fato 'sacerdote-segredo' (condição para revelar): olha um recurso de "
            "Irmão Vael sem exigir que o grupo esteja em Ruínas do Templo; se o valor mudar longe "
            "do grupo, o marco ou o fato conta isso a todos"
        ]


def test_explain_an_uppercase_id_asks_for_uppercase(raw):
    raw["beats"][0]["activate_when"] = [
        {"kind": "resource_at_least", "who": "any_character", "resource": "fe", "value": 1}
    ]
    out = explained(raw)
    assert out["beats.0.activate_when.0.resource"] == (
        "'resource' só pode ter letras maiúsculas sem acento, números e '_', começando por letra"
    )


# --- check_campaign_data: o que o editor recebe ----------------------------------------

UNKNOWN_PLACE_RULE = {
    "id": "medo",
    "name": "Medo",
    "on": {"event": "move", "to_location_id": "caverna"},
    "do": [{"effect": "damage", "target": "each_character", "amount": "1"}],
}


def test_a_check_with_a_rule_error_reads_the_campaign_but_gives_nothing_to_play(
    tmp_path, campaign_data
):
    campaign_data["rules"] = [UNKNOWN_PLACE_RULE]
    result = check_campaign_data(campaign_data, tmp_path)
    assert result.errors
    assert result.campaign is None
    assert result.rules is None
    assert result.parsed is not None
    assert result.parsed.rules[0].id == "medo"
    assert result.system is not None
    assert result.system.id == "default"


def test_a_clean_check_gives_the_same_campaign_to_play_and_to_read(tmp_path, campaign_data):
    result = check_campaign_data(campaign_data, tmp_path)
    assert result.errors == []
    assert result.campaign is result.parsed
    assert result.rules is result.system


def test_a_check_with_a_broken_structure_reads_nothing(tmp_path, campaign_data):
    campaign_data["title"] = 3
    result = check_campaign_data(campaign_data, tmp_path)
    assert result.parsed is None
    assert result.system is None


def test_a_check_with_an_unknown_system_reads_nothing(tmp_path, campaign_data):
    campaign_data["rules_id"] = "inexistente"
    result = check_campaign_data(campaign_data, tmp_path)
    assert result.errors
    assert result.parsed is None
    assert result.system is None


def test_a_kit_item_that_only_looks_like_a_weapon_gets_a_warning(campaign_data, rules, pack):
    # "Punhos" é o nome da arma, mas o motor só a reconhece pelo id `punhos`.
    campaign_data["starting_kit"] = ["corda", "Punhos", "punhos"]
    assert findings(campaign_data, rules, pack) == [
        "aviso: kit inicial: 'Punhos' parece a arma 'punhos', mas só o id vale; "
        "escreva 'punhos' para o personagem poder atacar com ela"
    ]


def test_a_kit_with_ordinary_items_has_nothing_to_report(campaign_data, rules, pack):
    campaign_data["starting_kit"] = ["corda", "tocha"]
    assert findings(campaign_data, rules, pack) == []


def test_waiting_in_the_condition_does_not_cover_the_otherwise(campaign_data, rules, pack):
    done = [{"kind": "beat_done", "beat_id": beat} for beat in ("chegada", "pista")]
    early = {"effect": "complete_beat", "beat_id": "confronto"}
    harmless = {"effect": "heal", "target": "each_character", "amount": "1"}
    campaign_data["rules"] = [early_rule(when=done) | {"do": [harmless], "otherwise": [early]}]
    assert len(findings(campaign_data, rules, pack)) == 1


def otherwise_rule(*, when):
    early = {"effect": "complete_beat", "beat_id": "confronto"}
    harmless = {"effect": "heal", "target": "each_character", "amount": "1"}
    return early_rule(when=when) | {"do": [harmless], "otherwise": [early]}


def test_the_warning_of_an_otherwise_gives_an_advice_that_works(campaign_data, rules, pack):
    campaign_data["rules"] = [otherwise_rule(when=[{"kind": "turn_at_least", "turn": 5}])]
    [warning] = findings(campaign_data, rules, pack)
    assert "ponha o efeito no “então” de uma regra" in warning
    assert "Acrescente à regra" not in warning


def test_an_otherwise_that_only_runs_with_the_beat_done_does_not_warn(campaign_data, rules, pack):
    done = {"kind": "beat_done", "beat_id": "pista"}
    campaign_data["rules"] = [otherwise_rule(when=[{"kind": "not", "condition": done}])]
    assert findings(campaign_data, rules, pack) == []


def test_the_same_early_beat_in_both_branches_warns_once(campaign_data, rules, pack):
    early = {"effect": "complete_beat", "beat_id": "confronto"}
    check = {
        "effect": "check",
        "target": "each_character",
        "skill": "lutar",
        "difficulty": "normal",
        "on_pass": [early],
        "on_fail": [early],
    }
    campaign_data["rules"] = [early_rule() | {"do": [check]}]
    assert len(findings(campaign_data, rules, pack)) == 1


def structure_errors(campaign_data, *effects) -> dict[str, str]:
    campaign_data["rules"] = [early_rule() | {"do": list(effects)}]
    with pytest.raises(ValidationError) as caught:
        Campaign.model_validate(campaign_data)
    return dict(explain_validation_error(caught.value))


def test_a_structure_error_in_an_effect_points_to_its_line(campaign_data):
    empty = {"effect": "damage", "target": "actor", "amount": ""}
    check = {"effect": "check", "target": "actor", "skill": "lutar", "difficulty": "normal"}
    out = structure_errors(campaign_data, empty, check | {"on_fail": [empty]})
    assert set(out) == {"rules.0.do.0.amount", "rules.0.do.1.on_fail.0.amount"}


def test_a_check_inside_another_is_explained(campaign_data):
    check = {"effect": "check", "target": "actor", "skill": "lutar", "difficulty": "normal"}
    out = structure_errors(campaign_data, check | {"on_pass": [check]})
    assert out["rules.0.do.0.on_pass.0"].endswith("um teste não cabe dentro de outro")
    out = structure_errors(campaign_data, {"effect": "explodir"})
    assert out["rules.0.do.0"].endswith("tipo de efeito que não cabe aqui")
