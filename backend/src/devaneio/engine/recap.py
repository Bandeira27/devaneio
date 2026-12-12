"""A memória da partida: o log de eventos resumido em linhas curtas para o LLM lembrar.

Função pura, sem LLM e sem estado novo: é recalculada do log a cada pedido, então sobrevive a
fechar a mesa e nunca contradiz o que o motor gravou. Só conta o que o grupo viu: quem chama passa
em ``hide_events`` os índices que o grupo não pode ver, e o que é do anfitrião (a disposição dos
NPCs) só entra com ``include_private``. Quanto cabe no prompt é problema de quem formata.
"""

from __future__ import annotations

from collections.abc import Callable

from devaneio.rules import CheckOutcome, RuleSystem
from devaneio.schema import Campaign, Event, GameState, Recap, RecapLine

from .checks import OUTCOME_LABELS
from .lookup import event_npc_ids, npc_ids_at

# Tetos por parte, para um jogo longo não crescer sem fim: ficam as lembranças mais novas.
MAX_HERE = 12
MAX_ELSEWHERE = 6
MAX_BEATS = 8
MAX_BEFORE = 10
MAX_LINE = 160

# Eventos que só o anfitrião vê: o jogador não tem o número da disposição.
PRIVATE_KINDS = frozenset({"disposition_changed"})
BEAT_KINDS = frozenset({"beat_done", "beat_failed"})
CRITICAL = (CheckOutcome.CRITICAL_SUCCESS.value, CheckOutcome.CRITICAL_FAILURE.value)


def recap(
    state: GameState,
    campaign: Campaign,
    rules: RuleSystem,
    *,
    hide_events: frozenset[int] = frozenset(),
    include_private: bool = False,
) -> Recap:
    """A memória da partida no ponto em que o estado está.

    ``hide_events``: índices dos eventos que o grupo não pode ver (nunca entram, nem de raspão).
    ``include_private``: com ele entram também os eventos só do anfitrião.
    """
    names = _Names(state, campaign, rules)
    present = npc_ids_at(state, state.current_location_id)
    here: list[RecapLine] = []
    elsewhere: list[RecapLine] = []
    beats: list[RecapLine] = []
    before: list[RecapLine] = []
    for index, event in enumerate(state.events):
        if index in hide_events or (event.kind in PRIVATE_KINDS and not include_private):
            continue
        npcs = event_npc_ids(event)
        if npcs:
            section = here if present.intersection(npcs) else elsewhere
            build = names.about_npc
        elif event.kind in BEAT_KINDS:
            section, build = beats, names.verbatim
        elif _memorable(event):
            section, build = before, names.about_group
        else:
            continue
        text = build(event)
        if text:
            section.append(RecapLine(turn=event.turn, text=_cut(text)))
    return Recap(
        now=_now(state, names, present),
        here=here[-MAX_HERE:],
        beats=beats[-MAX_BEATS:],
        before=before[-MAX_BEFORE:],
        elsewhere=elsewhere[-MAX_ELSEWHERE:],
    )


def _memorable(event: Event) -> bool:
    """Se um evento sem NPC vale a lembrança: viagem, revelação, queda ou teste crítico."""
    if event.kind in ("move", "reveal"):
        return True
    if event.kind == "damage":
        return event.data.get("incapacitated") is True
    return event.kind == "check" and event.data.get("outcome") in CRITICAL


def _cut(text: str) -> str:
    return text if len(text) <= MAX_LINE else text[: MAX_LINE - 1].rstrip() + "…"


def _now(state: GameState, names: _Names, present: frozenset[str]) -> list[RecapLine]:
    """O grupo agora: o local, como está cada personagem e quem está aqui."""
    lines = [f"Local: {names.location(state.current_location_id)}"]
    if state.characters:
        lines.append(
            "Grupo: "
            + ", ".join(
                f"{c.name} ({'caído, ' if c.hp <= 0 else ''}hp {c.hp}/{c.max_hp})"
                for c in state.characters.values()
            )
        )
    npcs = [
        f"{names.npc(npc_id)}{'' if _standing(state, npc_id) else ' (caído)'}"
        for npc_id in sorted(present)
    ]
    if npcs:
        lines.append("Aqui: " + ", ".join(npcs))
    return [RecapLine(turn=state.turn, text=line) for line in lines]


def _standing(state: GameState, npc_id: str) -> bool:
    npc = state.npcs[npc_id]
    return npc.alive and npc.hp > 0


class _Names:
    """Os nomes que as linhas citam; um id que saiu da campanha aparece como ele mesmo."""

    def __init__(self, state: GameState, campaign: Campaign, rules: RuleSystem) -> None:
        self._characters = {c.id: c.name for c in state.characters.values()}
        self._npcs = {n.id: n.name for n in campaign.npcs}
        self._locations = {loc.id: loc.name for loc in campaign.locations}
        self._skills = {s.id: s.name for s in rules.skills}

    def npc(self, npc_id: str) -> str:
        return self._npcs.get(npc_id, npc_id)

    def location(self, location_id: str) -> str:
        return self._locations.get(location_id, location_id)

    def who(self, kind: object, who_id: object) -> str | None:
        """O nome de quem o evento cita, ou ``None`` se o evento não diz."""
        if kind not in ("character", "npc") or not isinstance(who_id, str):
            return None
        table = self._characters if kind == "character" else self._npcs
        return table.get(who_id, who_id)

    def verbatim(self, event: Event) -> str:
        return event.text

    def about_group(self, event: Event) -> str:
        """Linha de um evento sem NPC: o texto do motor, ou a queda de um personagem."""
        if event.kind != "damage":
            return event.text
        return self._fall(event)

    def about_npc(self, event: Event) -> str:
        """Linha de um evento com NPC, sem a conta dos dados."""
        builders: dict[str, Callable[[Event], str]] = {
            "check": self._check,
            "damage": self._damage,
            "talk": self.verbatim,
            "disposition_changed": self.verbatim,
        }
        build = builders.get(event.kind)
        return build(event) if build else ""

    def _check(self, event: Event) -> str:
        data = event.data
        actor = self.who(data.get("actor_kind"), data.get("actor_id"))
        if actor is None:
            return ""
        target = self.who(data.get("target_kind"), data.get("target_id"))
        skill = self._skills.get(str(data.get("skill_id")), "uma habilidade")
        if data.get("attack") is True and target:
            line = f"{actor} atacou {target}"
        elif target:
            line = f"{actor} testou {skill} em {target}"
        else:
            line = f"{actor} testou {skill}"
        try:
            return f"{line}: {OUTCOME_LABELS[CheckOutcome(str(data.get('outcome')))]}"
        except ValueError:
            return line

    def _damage(self, event: Event) -> str:
        data = event.data
        if data.get("incapacitated") is True:
            return self._fall(event)
        target = self.who(data.get("target_kind"), data.get("target_id"))
        amount = data.get("amount")
        if target is None or not isinstance(amount, int):
            return ""
        return f"{target} sofreu {amount} de dano"

    def _fall(self, event: Event) -> str:
        target = self.who(event.data.get("target_kind"), event.data.get("target_id"))
        return f"{target} caiu" if target else ""
