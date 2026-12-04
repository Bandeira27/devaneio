import type { Campaign, CampaignView, GameState, PlayerStateView } from '@contract/api_responses';
import { isFullCampaign, isFullState } from './host';

/**
 * O Livro: onde se consulta o mundo da campanha (locais, NPCs, facções). Aqui está a visão do anfitrião, montada da
 * `Campaign` inteira e do `GameState` inteiro; o servidor é quem decide o que cada papel recebe. O desenho está em
 * `docs/desenho-livro.md`.
 */

/** Um NPC com o estado atual; sem estado na partida (não deveria ocorrer) ele conta como de pé, sem vida a mostrar. */
export interface BookNpc {
  id: string;
  name: string;
  description: string;
  location: string;
  /** O nome da facção, se houver. */
  faction: string | null;
  hp: number;
  maxHp: number;
  alive: boolean;
  disposition: number;
  notes: string[];
}

/** Um local; `current` é onde o grupo está. */
export interface BookLocation {
  id: string;
  name: string;
  description: string;
  current: boolean;
  notes: string[];
}

/** Uma facção, com os nomes dos NPCs que pertencem a ela. */
export interface BookFaction {
  id: string;
  name: string;
  description: string;
  goals: string[];
  members: string[];
  notes: string[];
}

/** O Livro do anfitrião. */
export interface HostBook {
  npcs: BookNpc[];
  locations: BookLocation[];
  factions: BookFaction[];
}

/** Monta o Livro do anfitrião; `null` enquanto a campanha ou o estado inteiros não chegaram. */
export function hostBookOf(
  campaign: Campaign | CampaignView | null,
  state: GameState | PlayerStateView | null,
): HostBook | null {
  if (!isFullCampaign(campaign) || !isFullState(state)) {
    return null;
  }
  const full = state;
  const locationName = new Map(campaign.locations.map((l) => [l.id, l.name]));
  const factionName = new Map(campaign.factions.map((f) => [f.id, f.name]));

  const npcs = campaign.npcs.map<BookNpc>((npc) => {
    const now = full.npcs[npc.id];
    return {
      id: npc.id,
      name: npc.name,
      description: npc.description,
      location: now?.location_id
        ? (locationName.get(now.location_id) ?? now.location_id)
        : 'sem local',
      faction: npc.faction_id ? (factionName.get(npc.faction_id) ?? npc.faction_id) : null,
      hp: now?.hp ?? 0,
      maxHp: now?.max_hp ?? 0,
      alive: now?.alive ?? true,
      disposition: now?.disposition ?? npc.disposition,
      notes: npc.private_notes,
    };
  });

  const locations = campaign.locations.map<BookLocation>((location) => ({
    id: location.id,
    name: location.name,
    description: location.description,
    current: location.id === full.current_location_id,
    notes: location.private_notes,
  }));

  const factions = campaign.factions.map<BookFaction>((faction) => ({
    id: faction.id,
    name: faction.name,
    description: faction.description,
    goals: faction.goals,
    members: campaign.npcs.filter((n) => n.faction_id === faction.id).map((n) => n.name),
    notes: faction.private_notes,
  }));

  return { npcs, locations, factions };
}

/** Minúsculas e sem acento, para a busca não depender de como se digitou. */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** O que a busca e o filtro do Livro precisam de uma linha: nome, descrição e, nos NPCs, se está de pé. */
interface Searchable {
  name: string;
  description: string;
  alive?: boolean;
}

/**
 * As linhas cujo nome ou descrição contém o texto (sem ligar para acento nem maiúscula); texto vazio não filtra.
 * `onlyDown` deixa só os NPCs caídos.
 */
export function bookFilter<T extends Searchable>(
  rows: readonly T[],
  query: string,
  options: { onlyDown?: boolean } = {},
): T[] {
  const needle = fold(query.trim());
  return rows.filter(
    (row) =>
      (!options.onlyDown || row.alive === false) &&
      (needle === '' || fold(`${row.name} ${row.description}`).includes(needle)),
  );
}
