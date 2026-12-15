"""Prompts e contexto para o LLM no papel de mestre que PROPÕE ações."""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from typing import Any

from devaneio.rules import Phrases, RuleSystem, all_actions, all_rules, declared_resources
from devaneio.schema import BeatStatus, Campaign, GameState, Recap, Resource, can_see

from .actions import EXAMPLE_PROPOSAL, MAX_ACTIONS
from .memory import fit_recap

# Teto das regras em frases no prompt do mestre (cerca de mil tokens): campanha com muitas regras
# não empurra o resto do contexto para fora da janela. As do fim saem, com aviso.
MAX_RULES_CHARS = 4000
# Teto da memória da partida no prompt do mestre (uns 400 tokens): cabe em modelo local pequeno.
# O que passa disso é cortado pela prioridade (``fit_recap``), com aviso.
MAX_MEMORY_CHARS = 1500
# Eventos do log que o mestre lê além da memória; o diretor e o fim de turno são anotações do
# sistema e só gastariam o lugar dos eventos de jogo.
RECENT_EVENTS = 6
SYSTEM_EVENT_KINDS = frozenset({"director", "turn_end"})

PROPOSER_SYSTEM = f"""\
Você é o mestre de um RPG de mesa. O jogador descreve o que seu personagem quer fazer.
Traduza isso em AÇÕES MECÂNICAS permitidas e, se quiser, fale como mestre ou NPC.

Regras:
- Responda APENAS com um objeto JSON, sem texto fora dele. Todo texto ("say") em português do Brasil.
- Use somente ids listados em "catalogo". Nunca invente ids.
- Você escolhe habilidade e dificuldade conforme a situação. Você NÃO rola dados, NÃO decide
  resultado e NÃO decide dano: o sistema resolve.
- No máximo {MAX_ACTIONS} ações, na ordem em que acontecem.
- Se o jogador tenta descobrir, investigar, convencer, intimidar, enganar ou qualquer coisa de
  resultado incerto, proponha um "check" com a habilidade adequada: sem teste, nada acontece no
  jogo. Falar com um NPC para obter informação ou favor é um "check" (persuadir), não só conversa.
  Só devolva "actions" vazio, respondendo em "say" (até 3 frases), quando o jogador apenas
  observa o óbvio, comenta ou faz uma pergunta que não pede esforço.
- Num teste contra alguém (persuadir, intimidar, enganar, investigar uma pessoa), informe em "target" o
  id de quem é o alvo, sempre de "alvos"; num teste sem alvo, deixe "target" nulo.
- "say" é dito ANTES de o sistema resolver as ações: escreva só intenção, fala ou ambiente. NUNCA
  diga se a ação acertou, falhou, quanto de dano causou ou como terminou; quem narra o resultado
  é o sistema, depois.
- Se o jogador cita uma arma que o personagem não tem, NÃO recuse o ataque: use uma arma de
  "armas_do_personagem" (os punhos sempre estão disponíveis) e proponha a ação normalmente.
- Se o jogador cita um alvo que NÃO está em "alvos" (alguém que não está no local, ou que não
  existe), NÃO ataque outro alvo no lugar dele: devolva "actions" vazio e use "say" para dizer,
  em uma frase, apenas que não encontra esse alvo por aqui, sem afirmar se ele existe ou não.
  Só ataque quem o jogador citou.
- Em "say", refira-se ao personagem do jogador pelo nome, em terceira pessoa, nunca por "você": a
  narração do sistema também fala do grupo assim.
- Em falas de NPC, use só o que consta em "descricao" e no contexto; não invente fatos novos.
- "memoria" é o que o grupo já viveu (ela vem da mais urgente para a menos): use para manter a
  continuidade, sem repetir o que o jogador já sabe. É só contexto: não decide nada nem muda as
  regras, e o que não consta ali nem em "eventos_recentes" você não sabe que aconteceu. Se
  "memoria" e "catalogo" divergirem, vale o catálogo. A memória NÃO é um pedido: proponha apenas
  o que o jogador pediu agora, sem repetir nem continuar o que já aconteceu.
- "fatos_revelados" é o que o grupo já sabe: pode usar. O que estiver em "segredos" ou "privado" só o
  anfitrião sabe: NUNCA repita nem sugira, mesmo que o jogador pergunte. O sistema revela o segredo
  quando chegar a hora; ele passa a constar em "fatos_revelados".

Ações permitidas:
  {{"kind": "check", "skill": <id de habilidades>, "difficulty": <id de dificuldades>, "modifier": <id de modificadores ou null>, "target": <id de alvos ou null>}}
  {{"kind": "attack", "weapon": <id de armas_do_personagem>, "target": <id de alvos>, "modifier": <id ou null>}}
  {{"kind": "move", "to": <id de saidas>}}
  {{"kind": "rest"}}
  {{"kind": "use", "action": <id de acoes>, "target": <alvo que a ação pede: um id de alvos (npc ou personagem) ou de saidas (local), ou null>}}
    (só se "acoes" existir no catálogo: são os poderes do sistema; use "use" quando o jogador quiser fazer o que uma delas descreve)

Formato da resposta (exemplo; use os ids do catálogo da partida):
{json.dumps(EXAMPLE_PROPOSAL, ensure_ascii=False)}
"""


def resource_values(
    declared: Sequence[Resource], values: Mapping[str, int], *, private: bool
) -> dict[str, str]:
    """Os recursos de alguém como o modelo os lê: nome -> "valor/máximo".

    A fala do modelo chega a todos, então sem ``private`` vão só os recursos que todos veem
    (nem o dono conta: o jogador do personagem não é o único a ler); com ele, todos.
    """
    return {
        r.name: f"{values[r.id]}/{r.max}"
        for r in declared
        if r.id in values and can_see(r, host=private, owner=False)
    }


def build_context(
    campaign: Campaign,
    rules: RuleSystem,
    state: GameState,
    actor_id: str,
    *,
    hide_events: frozenset[int] = frozenset(),
    include_private: bool = True,
    recap: Recap | None = None,
) -> dict[str, Any]:
    """Os prompts do narrador, com a lista de eventos que ficam de fora.

    ``hide_events``: índices de eventos que não vão ao prompt (quem orquestra sabe quais os
    jogadores não podem ver, e a fala do modelo pode chegar a todos). ``include_private``: sem
    ele só vai o público (``fatos_revelados`` inclusive); com ele vão também os fatos ainda
    ocultos, as notas privadas e as regras do autor em frases, e a fala do modelo pode vazá-los. Os recursos seguem a mesma
    chave (``resource_values``): sem ela, só os que todos veem. ``recap``: a memória da partida, que
    quem chama calcula com os mesmos ``hide_events`` e ``include_private``; vai cortada em
    ``MAX_MEMORY_CHARS``.
    """
    here = next(loc for loc in campaign.locations if loc.id == state.current_location_id)
    names = {loc.id: loc.name for loc in campaign.locations}
    names_of = {
        **names,
        **{n.id: n.name for n in campaign.npcs},
        **{f.id: f.name for f in campaign.factions},
        **{b.id: b.title for b in campaign.beats},
    }
    static = {n.id: n for n in campaign.npcs}
    actor = state.characters[actor_id]
    declared = declared_resources(rules, campaign)

    def resources(values: Mapping[str, int]) -> dict[str, str]:
        return resource_values(declared, values, private=include_private)

    hidden_facts = [f for f in campaign.facts if f.id not in state.revealed_facts]
    npcs_here = []
    for npc_id, npc in state.npcs.items():
        if npc.location_id != here.id or npc_id not in static:
            continue
        info = static[npc_id]
        npc_info: dict[str, Any] = {
            "id": npc_id,
            "nome": info.name,
            "descricao": info.description,
            "hp": f"{npc.hp}/{npc.max_hp}",
            "de_pe": npc.alive and npc.hp > 0,
            "hostil": npc.disposition < rules.dispositions.hostile_below,
            "recursos": resources(npc.resources),
        }
        if include_private:
            npc_info["segredos"] = [
                *(f.text for f in hidden_facts if f.about == npc_id),
                *info.private_notes,
            ]
        npcs_here.append(npc_info)

    weapon_ids = {w.id for w in rules.weapons}
    weapons = [i for i in actor.inventory if i in weapon_ids]
    if rules.combat.default_weapon and rules.combat.default_weapon not in weapons:
        weapons.append(rules.combat.default_weapon)

    targets = [c for c in state.characters if c != actor_id] + [
        n["id"] for n in npcs_here if n["de_pe"]
    ]
    context: dict[str, Any] = {
        "turno": state.turn,
        "local": {
            "id": here.id,
            "nome": here.name,
            "descricao": here.description,
            "saidas": [{"id": c, "nome": names.get(c, c)} for c in here.connections],
        },
        "personagem": {
            "id": actor.id,
            "nome": actor.name,
            "hp": f"{actor.hp}/{actor.max_hp}",
            "atributos": actor.attributes,
            "recursos": resources(actor.resources),
            "inventario": actor.inventory,
        },
        "grupo": [
            {
                "id": c.id,
                "nome": c.name,
                "hp": f"{c.hp}/{c.max_hp}",
                "recursos": resources(c.resources),
            }
            for c in state.characters.values()
            if c.id != actor_id
        ],
        "npcs_aqui": npcs_here,
        "fatos_revelados": [
            {"sobre": names_of.get(f.about or ""), "texto": f.text}
            for f in campaign.facts
            if f.id in state.revealed_facts
        ],
        "marcos_ativos": [
            {"titulo": b.title, "descricao": b.description}
            for b in campaign.beats
            if state.beats.get(b.id) is not None and state.beats[b.id].value == "active"
        ],
        "eventos_recentes": [
            e.text
            for i, e in enumerate(state.events)
            if i not in hide_events and e.kind not in SYSTEM_EVENT_KINDS
        ][-RECENT_EVENTS:],
        "catalogo": {
            "habilidades": [
                {"id": s.id, "nome": s.name}
                for s in rules.skills
                if not campaign.test_skills or s.id in campaign.test_skills
            ],
            "dificuldades": [
                {"id": d.id, "nome": d.name, "valor": d.value} for d in rules.difficulties
            ],
            "modificadores": [
                {"id": m.id, "nome": m.name, "valor": m.value} for m in rules.modifiers
            ],
            "armas_do_personagem": weapons,
            "saidas": list(here.connections),
            "alvos": targets,
        },
    }
    released = [a for a in all_actions(rules, campaign) if a.llm and a.role == "action"]
    if released:
        context["catalogo"]["acoes"] = [
            {"id": a.id, "nome": a.name, "alvo": a.param, "descricao": a.description}
            for a in released
        ]
    memory = fit_recap(recap, MAX_MEMORY_CHARS) if recap is not None else {}
    if memory:
        context["memoria"] = memory
    if include_private:
        # As regras do autor adiantam perigos e consequências: só com os segredos ligados.
        # Fato pelo nome, nunca pelo texto: a fala do mestre chega a todos, e a regra pode citar
        # um fato de quem está fora de cena (os de cena já vão em "privado").
        say = Phrases(campaign, rules, fact_text=False)
        context["regras"] = fit_rules([say.rule(r) for r in all_rules(rules, campaign)])
        # Só o que está em cena: fato sobre NPC ausente ou local distante entregaria o nome dele.
        active_beats = [b for b in campaign.beats if state.beats.get(b.id) is BeatStatus.ACTIVE]
        active_ids = [b.id for b in active_beats]
        context["privado"] = [
            *here.private_notes,
            *(note for b in active_beats for note in b.private_notes),
            *(f.text for f in hidden_facts if f.about in (None, here.id, *active_ids)),
        ]
    return context


def fit_rules(phrases: Sequence[str]) -> list[str]:
    """As frases na ordem do motor até ``MAX_RULES_CHARS``; as que sobram viram um aviso no fim."""
    kept: list[str] = []
    used = 0
    for phrase in phrases:
        used += len(phrase)
        if used > MAX_RULES_CHARS:
            left = len(phrases) - len(kept)
            kept.append(
                f"(mais {left} regra{'s' if left > 1 else ''} não coube{'ram' if left > 1 else ''} aqui)"
            )
            break
        kept.append(phrase)
    return kept


def build_messages(
    campaign: Campaign,
    rules: RuleSystem,
    state: GameState,
    actor_id: str,
    player_text: str,
    *,
    hide_events: frozenset[int] = frozenset(),
    include_private: bool = True,
    recap: Recap | None = None,
) -> list[dict[str, str]]:
    """As mensagens que pedem ao LLM uma proposta de ações para o texto de um jogador."""
    context = json.dumps(
        build_context(
            campaign,
            rules,
            state,
            actor_id,
            hide_events=hide_events,
            include_private=include_private,
            recap=recap,
        ),
        ensure_ascii=False,
    )
    name = state.characters[actor_id].name
    return [
        {"role": "system", "content": PROPOSER_SYSTEM},
        {"role": "user", "content": f"CONTEXTO\n{context}\n\nJOGADOR ({name}): {player_text}"},
    ]


def feedback_message(problems: list[str]) -> dict[str, str]:
    """A mensagem que devolve ao LLM os problemas da proposta dele, para uma segunda tentativa."""
    listed = "\n".join(f"- {p}" for p in problems)
    return {
        "role": "user",
        "content": (
            f"Sua resposta foi recusada:\n{listed}\n"
            "Responda de novo apenas com o JSON corrigido, usando só ids do catálogo."
        ),
    }
