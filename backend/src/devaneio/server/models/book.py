"""O Livro como o grupo o lê: o que já conheceu do mundo, sem o que é do anfitrião."""

from __future__ import annotations

from devaneio.engine import known_npc_ids, npc_ids_at
from devaneio.rules import RuleSystem
from devaneio.schema import Campaign, GameState, Id, LoreEntry, StrictModel

from .campaign import BeatInfo, FactInfo, revealed_facts, started_beats


class BookLocation(StrictModel):
    """Um local por onde o grupo já passou (ou onde está agora), na ordem da campanha."""

    id: Id
    name: str
    description: str
    current: bool


class BookNpc(StrictModel):
    """Um NPC que o grupo já viu: nome e descrição públicos, e se está aqui.

    ``hostile`` e ``fallen`` só valem para quem está aqui (é o que o ``olhar`` já mostra); de quem
    ficou para trás são sempre falsos, porque o grupo não sabe como ele está agora. Quem caiu
    (``fallen``) não é hostil, qualquer que seja a disposição dele.
    """

    id: Id
    name: str
    description: str
    here: bool
    hostile: bool
    fallen: bool


class BookView(StrictModel):
    """O Livro de uma mesa: locais e NPCs conhecidos, marcos iniciados, fatos revelados e a crônica pública.

    Igual para todos os papéis. Ficam de fora, de propósito: ``private_notes``, facções e as metas
    delas, disposição e atributos dos NPCs, as saídas dos locais e tudo que o grupo ainda não
    conheceu (sem lacuna que mostre que algo existe). O que está guardado no estado soma-se à cena
    atual, então uma partida salva antes de o motor lembrar já mostra onde o grupo está.
    """

    locations: list[BookLocation]
    npcs: list[BookNpc]
    beats: list[BeatInfo]
    facts: list[FactInfo]
    lore: list[LoreEntry]

    @classmethod
    def of(cls, campaign: Campaign, state: GameState, rules: RuleSystem) -> BookView:
        """O Livro derivado da campanha, do estado atual e do limiar de hostilidade das regras."""
        here = state.current_location_id
        places = {*state.known_locations, here}
        present = npc_ids_at(state, here)
        people = known_npc_ids(state)
        hostile_below = rules.dispositions.hostile_below

        def fallen(npc_id: str) -> bool:
            held = state.npcs[npc_id]
            return npc_id in present and (not held.alive or held.hp <= 0)

        return cls(
            locations=[
                BookLocation(
                    id=loc.id, name=loc.name, description=loc.description, current=loc.id == here
                )
                for loc in campaign.locations
                if loc.id in places
            ],
            npcs=[
                BookNpc(
                    id=npc.id,
                    name=npc.name,
                    description=npc.description,
                    here=npc.id in present,
                    hostile=npc.id in present
                    and not fallen(npc.id)
                    and state.npcs[npc.id].disposition < hostile_below,
                    fallen=fallen(npc.id),
                )
                for npc in campaign.npcs
                if npc.id in people
            ],
            beats=started_beats(campaign, state),
            facts=revealed_facts(campaign, state),
            lore=list(campaign.lore),
        )
