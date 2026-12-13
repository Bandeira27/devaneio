import json

import pytest

from devaneio.engine import add_character, initial_state, move, reveal_fact
from devaneio.llm import MAX_ACTIONS, build_context, build_messages, feedback_message, prompts
from devaneio.llm.prompts import MAX_MEMORY_CHARS, PROPOSER_SYSTEM, fit_rules
from devaneio.rules import RuleSystem
from devaneio.schema import BeatStatus, Campaign, Event, FactDef, Recap, RecapLine


@pytest.fixture
def state(campaign, rules):
    s = initial_state(campaign, rules, 3)
    s = add_character(
        s, campaign, rules, character_id="aria", name="Aria", inventory=["espada", "tocha"]
    ).state
    return add_character(s, campaign, rules, character_id="zed", name="Zed").state


def test_context_at_the_village(campaign, rules, state):
    ctx = build_context(campaign, rules, state, "aria")
    assert ctx["local"]["id"] == "vila"
    assert ctx["local"]["saidas"] == [{"id": "floresta", "nome": "Floresta Cinzenta"}]
    assert [n["id"] for n in ctx["npcs_aqui"]] == ["ferreiro"]  # sacerdote está nas ruínas
    assert ctx["npcs_aqui"][0]["hostil"] is False
    assert ctx["npcs_aqui"][0]["de_pe"] is True
    assert ctx["personagem"]["id"] == "aria"
    assert [g["id"] for g in ctx["grupo"]] == ["zed"]
    assert ctx["catalogo"]["armas_do_personagem"] == ["espada", "punhos"]  # tocha não é arma
    assert ctx["catalogo"]["alvos"] == ["zed", "ferreiro"]
    assert ctx["catalogo"]["saidas"] == ["floresta"]
    assert {s["id"] for s in ctx["catalogo"]["habilidades"]} >= {"lutar", "furtividade"}
    assert {d["id"] for d in ctx["catalogo"]["dificuldades"]} == {
        "facil",
        "normal",
        "dificil",
        "heroica",
    }
    assert [m["titulo"] for m in ctx["marcos_ativos"]] == []  # nada ativado ainda


def test_context_at_the_ruins_shows_hostile_priest_and_secrets(campaign, rules, state):
    s = move(
        move(state, campaign, to_location_id="floresta").state, campaign, to_location_id="ruinas"
    ).state
    ctx = build_context(campaign, rules, s, "zed")
    priest = ctx["npcs_aqui"][0]
    assert priest["id"] == "sacerdote"
    assert priest["hostil"] is True
    assert priest["segredos"] == ["Irmão Vael é o líder do culto."]
    assert ctx["catalogo"]["armas_do_personagem"] == ["punhos"]
    assert ctx["eventos_recentes"][-1].startswith("O grupo vai de Floresta Cinzenta")


def test_messages_shape(campaign, rules, state):
    messages = build_messages(campaign, rules, state, "aria", "tento passar sem ser visto")
    assert [m["role"] for m in messages] == ["system", "user"]
    assert messages[0]["content"] == PROPOSER_SYSTEM
    assert "APENAS com um objeto JSON" in PROPOSER_SYSTEM
    assert f"No máximo {MAX_ACTIONS} ações" in PROPOSER_SYSTEM
    user = messages[1]["content"]
    assert user.startswith("CONTEXTO\n{")
    assert user.endswith("JOGADOR (Aria): tento passar sem ser visto")
    json.loads(user.split("\n")[1])  # o contexto é JSON válido


def test_feedback_lists_every_problem():
    msg = feedback_message(["a", "b"])
    assert msg["role"] == "user"
    assert "- a\n- b" in msg["content"]


def test_say_must_not_announce_the_outcome():
    # A fala é gerada antes da rolagem: se descrevesse o desfecho, o motor a desmentiria.
    assert "ANTES de o sistema resolver" in PROPOSER_SYSTEM
    assert "NUNCA" in PROPOSER_SYSTEM
    assert "acertou, falhou" in PROPOSER_SYSTEM


def test_uncertain_attempts_must_become_checks_not_just_talk():
    # Visto numa mesa: "investigo a vila e falo com todos" voltou só com fala, e nada foi testado.
    assert 'proponha um "check"' in PROPOSER_SYSTEM
    assert "persuadir" in PROPOSER_SYSTEM


def test_say_is_in_brazilian_portuguese_and_names_the_character():
    # Visto numa mesa: uma fala veio em inglês e outra tratava o jogador por "você".
    assert "português do Brasil" in PROPOSER_SYSTEM
    assert 'nunca por "você"' in PROPOSER_SYSTEM


def test_missing_weapon_falls_back_instead_of_refusing():
    # Visto no qwen 4B: sem a arma citada, ele recusava o ataque em vez de usar os punhos.
    assert "NÃO recuse o ataque" in PROPOSER_SYSTEM


def test_a_target_that_is_not_listed_must_not_be_swapped_for_another():
    # Visto no nemotron: "ataco o sacerdote" (fora de vista) virava um ataque ao ferreiro, que
    # estava ali e nada tinha a ver. Sem alvo à vista, a proposta é vazia e o "say" explica.
    assert "NÃO ataque outro alvo no lugar dele" in PROPOSER_SYSTEM
    # a fala não distingue alvo escondido de inexistente (o servidor também não distingue)
    assert "sem afirmar se ele existe ou não" in PROPOSER_SYSTEM


def test_hidden_events_stay_out_of_the_prompt_and_the_last_six_are_shown(campaign, rules, state):
    events = [Event(turn=0, kind="x", text=f"evento {i}") for i in range(9)]
    state = state.model_copy(update={"events": events})
    assert build_context(campaign, rules, state, "aria")["eventos_recentes"] == [
        f"evento {i}" for i in range(3, 9)
    ]
    shown = build_context(campaign, rules, state, "aria", hide_events=frozenset({5, 8}))
    assert shown["eventos_recentes"] == [
        "evento 1",
        "evento 2",
        "evento 3",
        "evento 4",
        "evento 6",
        "evento 7",
    ]
    messages = build_messages(campaign, rules, state, "aria", "oi", hide_events=frozenset({7}))
    assert "evento 7" not in messages[1]["content"]


def test_the_directors_notes_and_turn_ends_do_not_use_up_the_recent_events(campaign, rules, state):
    events = [
        Event(turn=0, kind="talk", text="Aria fala com Bram"),
        Event(turn=0, kind="director", text="Diretor: tensão 0.10; nada a fazer."),
        Event(turn=0, kind="turn_end", text="Fim do turno 0."),
    ]
    state = state.model_copy(update={"events": events})
    assert build_context(campaign, rules, state, "aria")["eventos_recentes"] == [
        "Aria fala com Bram"
    ]


def test_the_memory_goes_to_the_prompt_in_parts(campaign, rules, state):
    recap = Recap(
        now=[RecapLine(turn=2, text="Local: Vila de Pedra Alta")],
        here=[RecapLine(turn=1, text="Aria atacou Bram: falha")],
    )
    ctx = build_context(campaign, rules, state, "aria", recap=recap)
    assert ctx["memoria"] == {
        "agora": ["Local: Vila de Pedra Alta"],
        "aqui": ["turno 1: Aria atacou Bram: falha"],
    }


def test_without_a_memory_the_prompt_has_no_memory_key(campaign, rules, state):
    assert "memoria" not in build_context(campaign, rules, state, "aria")


def test_the_memory_is_cut_to_the_limit_of_the_master(campaign, rules, state):
    recap = Recap(here=[RecapLine(turn=i, text="x" * 100) for i in range(40)])
    memory = build_context(campaign, rules, state, "aria", recap=recap)["memoria"]
    used = sum(len(line) for lines in memory.values() for line in lines)
    assert used <= MAX_MEMORY_CHARS
    assert memory["aviso"][0].startswith("(mais ")


def test_the_master_is_told_what_the_memory_is_for():
    assert '"memoria"' in PROPOSER_SYSTEM
    assert "só contexto" in PROPOSER_SYSTEM


def test_secrets_can_be_left_out_of_the_prompt(campaign, rules, state):
    here = move(state, campaign, to_location_id="floresta").state
    ruins = move(here, campaign, to_location_id="ruinas").state
    with_secrets = build_context(campaign, rules, ruins, "aria")
    assert with_secrets["npcs_aqui"][0]["segredos"] == ["Irmão Vael é o líder do culto."]
    without = build_context(campaign, rules, ruins, "aria", include_private=False)
    assert "segredos" not in without["npcs_aqui"][0]
    assert without["npcs_aqui"][0]["nome"] == "Irmão Vael"
    messages = build_messages(campaign, rules, ruins, "aria", "oi", include_private=False)
    assert "líder do culto" not in messages[1]["content"]


def test_a_revealed_fact_is_public_and_a_hidden_one_is_private(campaign, rules, state):
    with_notes = campaign.model_copy(
        update={
            "locations": [
                loc.model_copy(update={"private_notes": ["a vila esconde um poço"]})
                if loc.id == "vila"
                else loc
                for loc in campaign.locations
            ],
            "facts": [
                FactDef(id="culto", text="O culto é real."),
                FactDef(id="poco", text="O poço leva às ruínas."),
            ],
        }
    )
    revealed = reveal_fact(state, with_notes, fact_id="culto").state

    public = build_context(with_notes, rules, revealed, "aria", include_private=False)
    assert public["fatos_revelados"] == [{"sobre": None, "texto": "O culto é real."}]
    assert "privado" not in public
    flat = json.dumps(public, ensure_ascii=False)
    assert "O poço leva às ruínas." not in flat
    assert "a vila esconde um poço" not in flat

    private = build_context(with_notes, rules, revealed, "aria", include_private=True)
    assert private["fatos_revelados"] == public["fatos_revelados"]
    assert private["privado"] == ["a vila esconde um poço", "O poço leva às ruínas."]
    assert "O culto é real." not in private["privado"]


def test_a_revealed_fact_about_an_npc_names_who_it_is_about(campaign, rules, state):
    with_fact = campaign.model_copy(
        update={"facts": [FactDef(id="forja", text="Sabe forjar.", about="ferreiro")]}
    )
    revealed = reveal_fact(state, with_fact, fact_id="forja").state
    ctx = build_context(with_fact, rules, revealed, "aria", include_private=False)
    assert ctx["fatos_revelados"] == [{"sobre": "Bram", "texto": "Sabe forjar."}]
    hidden = build_context(with_fact, rules, state, "aria", include_private=True)
    assert hidden["npcs_aqui"][0]["segredos"] == ["Sabe forjar."]
    assert hidden["fatos_revelados"] == []


def test_private_context_only_covers_what_is_in_scene(campaign, rules, state):
    scoped = campaign.model_copy(
        update={
            "facts": [
                FactDef(id="aqui", text="Fato do local.", about="vila"),
                FactDef(id="geral", text="Fato geral."),
                FactDef(id="longe", text="Fato de outro local.", about="floresta"),
                FactDef(id="ausente", text="Fato de NPC que não está aqui.", about="sacerdote"),
                FactDef(id="marco-ativo", text="Fato do marco ativo.", about="chegada"),
                FactDef(id="marco-pendente", text="Fato de marco pendente.", about="confronto"),
            ]
        }
    )
    state = state.model_copy(deep=True)
    state.beats["chegada"] = BeatStatus.ACTIVE
    private = build_context(scoped, rules, state, "aria", include_private=True)["privado"]
    assert "Fato do local." in private
    assert "Fato geral." in private
    assert "Fato do marco ativo." in private
    assert "Fato de outro local." not in private
    assert "Fato de NPC que não está aqui." not in private
    assert "Fato de marco pendente." not in private


# --- recursos ---------------------------------------------------------------------------


@pytest.fixture
def with_resources(campaign_data, rules):
    campaign_data["resources"] = [
        {"id": "FE", "name": "Fé", "max": 5, "default": 2},
        {"id": "STRESS", "name": "Estresse", "max": 10, "default": 4, "visible_to": "owner"},
        {"id": "SEGREDO", "name": "Segredo", "max": 3, "default": 1, "visible_to": "host"},
    ]
    campaign = Campaign.model_validate(campaign_data)
    s = initial_state(campaign, rules, 3)
    s = add_character(s, campaign, rules, character_id="aria", name="Aria").state
    s = add_character(s, campaign, rules, character_id="zed", name="Zed").state
    return campaign, s


def test_without_secrets_the_model_sees_only_public_resources_even_of_the_actor(
    with_resources, rules
):
    campaign, state = with_resources
    ctx = build_context(campaign, rules, state, "aria", include_private=False)
    assert ctx["personagem"]["recursos"] == {"Fé": "2/5"}
    assert ctx["grupo"][0]["recursos"] == {"Fé": "2/5"}
    assert ctx["npcs_aqui"][0]["recursos"] == {"Fé": "2/5"}
    assert "Estresse" not in json.dumps(ctx, ensure_ascii=False)
    assert "Segredo" not in json.dumps(ctx, ensure_ascii=False)


def test_with_secrets_the_model_sees_every_resource(with_resources, rules):
    campaign, state = with_resources
    ctx = build_context(campaign, rules, state, "aria", include_private=True)
    assert ctx["personagem"]["recursos"] == {"Fé": "2/5", "Estresse": "4/10", "Segredo": "1/3"}


def test_with_secrets_others_and_npcs_show_every_resource_too(with_resources, rules):
    campaign, state = with_resources
    ctx = build_context(campaign, rules, state, "aria", include_private=True)
    every = {"Fé": "2/5", "Estresse": "4/10", "Segredo": "1/3"}
    assert ctx["grupo"][0]["recursos"] == every
    assert ctx["npcs_aqui"][0]["recursos"] == every


def test_the_rules_reach_the_model_only_with_secrets(campaign_data, rules, state):
    campaign_data["rules"] = [
        {
            "id": "medo",
            "name": "Medo",
            "on": {"event": "move", "to_location_id": "ruinas"},
            "do": [{"effect": "damage", "target": "each_character", "amount": "1d4"}],
        }
    ]
    campaign = Campaign.model_validate(campaign_data)
    public = build_context(campaign, rules, state, "aria", include_private=False)
    secret = build_context(campaign, rules, state, "aria", include_private=True)
    assert "regras" not in public
    assert secret["regras"] == [
        "Quando o grupo for para Ruínas do Templo, cada personagem sofre 1d4 de dano."
    ]


def test_with_secrets_the_system_rules_come_before_the_campaign_ones(
    campaign_data, rules_data, state
):
    rules_data["rules"] = [
        {
            "id": "folego",
            "name": "Fôlego",
            "on": {"event": "turn_end"},
            "do": [{"effect": "heal", "target": "each_character", "amount": "1"}],
        }
    ]
    campaign_data["rules"] = [
        {
            "id": "medo",
            "name": "Medo",
            "on": {"event": "move", "to_location_id": "ruinas"},
            "do": [{"effect": "damage", "target": "each_character", "amount": "1d4"}],
        }
    ]
    campaign = Campaign.model_validate(campaign_data)
    secret = build_context(
        campaign, RuleSystem.model_validate(rules_data), state, "aria", include_private=True
    )
    assert secret["regras"] == [
        "Ao fim de cada turno, cada personagem recupera 1 de vida.",
        "Quando o grupo for para Ruínas do Templo, cada personagem sofre 1d4 de dano.",
    ]


def test_the_rules_name_a_fact_without_its_text_for_the_model(campaign_data, rules, state):
    """A fala do mestre chega a todos: o texto do fato fica de fora, mesmo com segredos."""
    campaign_data["rules"] = [
        {
            "id": "pista",
            "name": "Pista",
            "on": {"event": "turn_end"},
            "do": [{"effect": "reveal_fact", "fact_id": "ferreiro-segredo"}],
        }
    ]
    campaign = Campaign.model_validate(campaign_data)
    text = next(f.text for f in campaign.facts if f.id == "ferreiro-segredo")
    secret = build_context(campaign, rules, state, "aria", include_private=True)
    assert secret["regras"] == ["Ao fim de cada turno, um fato oculto é revelado."]
    assert text not in json.dumps(secret["regras"], ensure_ascii=False)


def test_rules_within_the_cap_all_go(monkeypatch):
    monkeypatch.setattr(prompts, "MAX_RULES_CHARS", 6)
    assert fit_rules(["abc", "def"]) == ["abc", "def"]


def test_rules_past_the_cap_are_cut_from_the_end_with_a_notice(monkeypatch):
    monkeypatch.setattr(prompts, "MAX_RULES_CHARS", 6)
    assert fit_rules(["abc", "def", "g", "h"]) == [
        "abc",
        "def",
        "(mais 2 regras não couberam aqui)",
    ]
    assert fit_rules(["abc", "def", "g"]) == ["abc", "def", "(mais 1 regra não coube aqui)"]


def test_a_social_check_names_who_it_is_aimed_at():
    assert '"target": <id de alvos ou null>' in PROPOSER_SYSTEM
    assert "teste contra alguém" in PROPOSER_SYSTEM
