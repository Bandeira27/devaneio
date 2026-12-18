import type {
  BookView,
  Campaign,
  CampaignView,
  GameState,
  PlayerStateView,
} from '@contract/api_responses';
import { isFullCampaign, isFullState } from './host';

/**
 * O Livro: onde se consulta o mundo da campanha. Um modelo só para os dois papéis, com dois adaptadores: o do
 * anfitrião (a `Campaign` inteira e o `GameState` inteiro: tudo, com notas privadas) e o do jogador (a resposta de
 * `GET /tables/{id}/book`: só o que o grupo já conheceu). O servidor é quem decide o que cada papel recebe; campo
 * que só um dos papéis tem fica `null` ou vazio no outro. O desenho está em `docs/desenho-livro.md`.
 */

/** Um NPC. `location`, `hp`, `disposition` e `notes` só o anfitrião tem; `hostile`, o jogador só de quem está aqui e o anfitrião de todos (quando o limiar chegou); `alive`, o anfitrião sempre e o jogador só de quem está aqui. */
export interface BookNpc {
  id: string;
  name: string;
  description: string;
  /** O NPC está no local do grupo agora. */
  here: boolean;
  /** Hostil agora (só do que está aqui; `null` quando a visão não diz). */
  hostile: boolean | null;
  /** Onde está (nome do local), ou `null` quando a visão não diz. */
  location: string | null;
  /** O nome da facção, se houver (só o anfitrião). */
  faction: string | null;
  hp: { value: number; max: number } | null;
  /** Se está de pé; `null` quando a visão não diz. */
  alive: boolean | null;
  disposition: number | null;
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

/** Um fato que o grupo já sabe; `name` é o texto dele (assim a lista e a busca tratam todas as linhas igual). */
export interface BookFact {
  id: string;
  name: string;
}

/** Um marco que já começou; `name` é o título dele. */
export interface BookBeat {
  id: string;
  name: string;
}

/** Uma página da crônica (a história do mundo, pública): `name` é o título e `description`, o texto. */
export interface BookLore {
  id: string;
  name: string;
  description: string;
}

/**
 * O Livro de quem lê. `factions`, `facts` e `beats` são `null` onde aquela parte não existe para o papel: o
 * anfitrião tem facções (e marcos e fatos no painel Trama); o grupo tem fatos e marcos (e nunca facções).
 */
export interface Book {
  /** Quem lê: o anfitrião vê a campanha toda; o grupo, o que já conheceu (e os textos vazios dizem isso). */
  audience: 'host' | 'group';
  npcs: BookNpc[];
  locations: BookLocation[];
  factions: BookFaction[] | null;
  facts: BookFact[] | null;
  beats: BookBeat[] | null;
  /** A crônica, na ordem do autor; os dois papéis a leem. */
  lore: BookLore[];
}

/** As páginas da crônica como linhas do Livro (o mesmo mapeamento para os dois papéis). */
function loreOf(pages: readonly { id: string; title: string; text: string }[]): BookLore[] {
  return pages.map((page) => ({ id: page.id, name: page.title, description: page.text }));
}

/**
 * Monta o Livro do anfitrião; `null` enquanto a campanha ou o estado inteiros não chegaram. `hostileBelow` é o limiar
 * do sistema de regras (`RulesView.hostile_below`): com ele, `hostile` segue a regra do motor (vivo, de pé e com
 * disposição abaixo do limiar), de qualquer NPC, esteja ou não no local do grupo; sem ele, fica `null`.
 */
export function hostBookOf(
  campaign: Campaign | CampaignView | null,
  state: GameState | PlayerStateView | null,
  hostileBelow: number | null = null,
): Book | null {
  if (!isFullCampaign(campaign) || !isFullState(state)) {
    return null;
  }
  const full = state;
  const locationName = new Map(campaign.locations.map((l) => [l.id, l.name]));
  const factionName = new Map(campaign.factions.map((f) => [f.id, f.name]));

  const npcs = campaign.npcs.map<BookNpc>((npc) => {
    const now = full.npcs[npc.id];
    const disposition = now?.disposition ?? npc.disposition;
    return {
      id: npc.id,
      name: npc.name,
      description: npc.description,
      here: now?.location_id === full.current_location_id,
      hostile:
        hostileBelow === null
          ? null
          : (now?.alive ?? true) && (now?.hp ?? 1) > 0 && disposition < hostileBelow,
      location: now?.location_id
        ? (locationName.get(now.location_id) ?? now.location_id)
        : 'sem local',
      faction: npc.faction_id ? (factionName.get(npc.faction_id) ?? npc.faction_id) : null,
      hp: now ? { value: now.hp, max: now.max_hp } : null,
      alive: now?.alive ?? true,
      disposition,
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

  return {
    audience: 'host',
    npcs,
    locations,
    factions,
    facts: null,
    beats: null,
    lore: loreOf(campaign.lore),
  };
}

/** O Livro do grupo, da resposta do servidor (que já traz só o que o grupo conheceu). */
export function groupBookOf(view: BookView): Book {
  return {
    audience: 'group',
    npcs: view.npcs.map<BookNpc>((npc) => ({
      id: npc.id,
      name: npc.name,
      description: npc.description,
      here: npc.here,
      hostile: npc.here ? npc.hostile : null,
      location: null,
      faction: null,
      hp: null,
      alive: npc.here ? !npc.fallen : null, // só de quem está aqui: de quem ficou para trás o grupo não sabe
      disposition: null,
      notes: [],
    })),
    locations: view.locations.map<BookLocation>((location) => ({
      id: location.id,
      name: location.name,
      description: location.description,
      current: location.current,
      notes: [],
    })),
    factions: null,
    facts: view.facts.map<BookFact>((fact) => ({ id: fact.id, name: fact.text })),
    beats: view.beats.map<BookBeat>((beat) => ({ id: beat.id, name: beat.title })),
    lore: loreOf(view.lore),
  };
}

/** Minúsculas e sem acento, para a busca não depender de como se digitou. */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** O que a busca e o filtro do Livro precisam de uma linha: nome, descrição e, nos NPCs, se está de pé e se é hostil. */
interface Searchable {
  name: string;
  description?: string;
  alive?: boolean | null;
  hostile?: boolean | null;
}

/**
 * As linhas cujo nome ou descrição contém o texto (sem ligar para acento nem maiúscula); texto vazio não filtra.
 * `onlyDown` deixa só os NPCs caídos; `onlyHostile`, só os hostis.
 */
export function bookFilter<T extends Searchable>(
  rows: readonly T[],
  query: string,
  options: { onlyDown?: boolean; onlyHostile?: boolean } = {},
): T[] {
  const needle = fold(query.trim());
  return rows.filter(
    (row) =>
      (!options.onlyDown || row.alive === false) &&
      (!options.onlyHostile || row.hostile === true) &&
      (needle === '' || fold(`${row.name} ${row.description ?? ''}`).includes(needle)),
  );
}
