import type { Campaign } from '@contract/api_responses';
import { entriesOf, type ItemEntry } from './campaign-index';
import {
  renameInAction,
  renameInCondition,
  renameInRule,
  type ItemKind,
  type Rename,
} from './references';

/**
 * O que se liga a um item da campanha (quem está num local, os caminhos, os fatos sobre alguém, quem o cita) e como
 * ligar dois itens. Funções puras: a tela mostra os grupos e o `EditorStore` aplica a ligação.
 */

/** Um item da campanha: o tipo e o id. */
export interface ItemRef {
  kind: ItemKind;
  id: string;
}

/** Um grupo de ligações de um item. */
export interface LinkGroup {
  id:
    | 'here'
    | 'ways'
    | 'from'
    | 'place'
    | 'faction'
    | 'members'
    | 'before'
    | 'after'
    | 'about'
    | 'subject'
    | 'cited';
  title: string;
  items: ItemEntry[];
  /** O tipo que se pode criar ou ligar por este grupo; sem ele, o grupo só mostra (e some quando vazio). */
  adds?: ItemKind;
  /** A ligação vai do item novo para o aberto (o marco novo vem antes dele), e não o contrário. */
  reversed?: boolean;
}

/** Os tipos de que um fato pode falar, na ordem em que o id é procurado (o `about` não diz o tipo). */
const SUBJECTS: readonly ItemKind[] = ['location', 'npc', 'faction', 'beat'];

/** O item de que um fato fala, ou `null`. Se dois tipos têm o mesmo id, vale o primeiro: o assunto é um só. */
export function factSubject(campaign: Campaign, about: string | null): ItemEntry | null {
  for (const kind of about === null ? [] : SUBJECTS) {
    const found = entriesOf(campaign, kind).find((e) => e.id === about);
    if (found) {
      return found;
    }
  }
  return null;
}

/** Os grupos de ligações de um item, na ordem da tela. Grupo vazio que não oferece criar nem ligar não vem. */
export function linksOf(campaign: Campaign, ref: ItemRef): LinkGroup[] {
  return groupsOf(campaign, ref).filter((g) => g.items.length > 0 || g.adds !== undefined);
}

function groupsOf(campaign: Campaign, ref: ItemRef): LinkGroup[] {
  const pick = (kind: ItemKind, keep: (position: number) => boolean): ItemEntry[] =>
    entriesOf(campaign, kind).filter((e) => keep(e.position));
  const withId = (kind: ItemKind, ids: readonly (string | null | undefined)[]): ItemEntry[] =>
    entriesOf(campaign, kind).filter((e) => ids.includes(e.id));
  const cited: LinkGroup = { id: 'cited', title: 'Citado em', items: citing(campaign, ref) };
  // O fato só guarda o id do assunto. Se outro tipo tem o mesmo id e vem antes, o fato falaria dele: melhor não oferecer.
  const subject = factSubject(campaign, ref.id);
  const mine = subject?.kind === ref.kind;
  const about: LinkGroup = {
    id: 'about',
    title: 'Fatos sobre isto',
    ...(mine ? { adds: 'fact' as const } : {}),
    items: pick('fact', (i) => mine && campaign.facts[i]?.about === ref.id),
  };
  switch (ref.kind) {
    case 'location': {
      const ways = campaign.locations.find((l) => l.id === ref.id)?.connections ?? [];
      return [
        {
          id: 'here',
          title: 'NPCs aqui',
          adds: 'npc',
          items: pick('npc', (i) => campaign.npcs[i]?.location_id === ref.id),
        },
        { id: 'ways', title: 'Caminhos', adds: 'location', items: withId('location', ways) },
        {
          id: 'from',
          title: 'Chega-se de',
          items: entriesOf(campaign, 'location').filter(
            (e) =>
              !ways.includes(e.id) &&
              campaign.locations[e.position]?.connections.includes(ref.id) === true,
          ),
        },
        about,
        cited,
      ];
    }
    case 'npc': {
      const npc = campaign.npcs.find((n) => n.id === ref.id);
      return [
        { id: 'place', title: 'Onde está', items: withId('location', [npc?.location_id]) },
        { id: 'faction', title: 'Facção', items: withId('faction', [npc?.faction_id]) },
        about,
        cited,
      ];
    }
    case 'faction':
      return [
        {
          id: 'members',
          title: 'Membros',
          adds: 'npc',
          items: pick('npc', (i) => campaign.npcs[i]?.faction_id === ref.id),
        },
        about,
        cited,
      ];
    case 'beat': {
      const beat = campaign.beats.find((b) => b.id === ref.id);
      return [
        {
          id: 'before',
          title: 'Vem depois de',
          adds: 'beat',
          reversed: true,
          items: withId('beat', beat?.requires ?? []),
        },
        {
          id: 'after',
          title: 'Abre caminho para',
          adds: 'beat',
          items: pick('beat', (i) => campaign.beats[i]?.requires.includes(ref.id) === true),
        },
        about,
        cited,
      ];
    }
    case 'fact': {
      const fact = campaign.facts.find((f) => f.id === ref.id);
      const subject = factSubject(campaign, fact?.about ?? null);
      return [{ id: 'subject', title: 'Sobre', items: subject ? [subject] : [] }, cited];
    }
    default:
      return [];
  }
}

/**
 * Os itens que já existem e ainda dá para ligar por um grupo: fora o próprio e os já ligados; dos fatos, só os que não
 * falam de ninguém; dos marcos, nenhum que feche uma roda (um marco que espera por si mesmo nunca começa).
 */
export function linkable(campaign: Campaign, ref: ItemRef, group: LinkGroup): ItemEntry[] {
  if (group.adds === undefined) {
    return [];
  }
  const linked = new Set(group.items.map((item) => item.id));
  const free = entriesOf(campaign, group.adds).filter(
    (e) => !linked.has(e.id) && !(e.kind === ref.kind && e.id === ref.id),
  );
  switch (group.adds) {
    case 'fact':
      return free.filter((e) => campaign.facts[e.position]?.about === null);
    case 'beat':
      return free.filter((e) =>
        group.reversed ? !needs(campaign, e.id, ref.id) : !needs(campaign, ref.id, e.id),
      );
    default:
      return free;
  }
}

/**
 * A campanha sem a ligação que põe `other` neste grupo de `ref`; o inverso de `linkItems`. Um caminho sai nos dois sentidos,
 * como foi ligado. "Citado em" não é uma ligação que se desfaça daqui (é uma condição ou regra): devolve a mesma campanha.
 */
export function unlinkItems(
  campaign: Campaign,
  ref: ItemRef,
  group: LinkGroup['id'],
  other: ItemRef,
): Campaign {
  const change = <T extends { id: string }>(list: T[], id: string, patch: (item: T) => T): T[] =>
    list.map((item) => (item.id === id ? patch(item) : item));
  const without = (ids: string[], id: string): string[] => ids.filter((one) => one !== id);
  const npc = (id: string, patch: Partial<Campaign['npcs'][number]>): Campaign => ({
    ...campaign,
    npcs: change(campaign.npcs, id, (n) => ({ ...n, ...patch })),
  });
  const fact = (id: string): Campaign => ({
    ...campaign,
    facts: change(campaign.facts, id, (f) => ({ ...f, about: null })),
  });
  const beat = (id: string, before: string): Campaign => ({
    ...campaign,
    beats: change(campaign.beats, id, (b) => ({ ...b, requires: without(b.requires, before) })),
  });
  switch (group) {
    case 'here':
      return npc(other.id, { location_id: null });
    case 'place':
      return npc(ref.id, { location_id: null });
    case 'members':
      return npc(other.id, { faction_id: null });
    case 'faction':
      return npc(ref.id, { faction_id: null });
    case 'ways':
    case 'from': {
      const pair = [ref.id, other.id];
      const locations = campaign.locations.map((l) =>
        pair.includes(l.id)
          ? { ...l, connections: l.connections.filter((to) => !pair.includes(to)) }
          : l,
      );
      return { ...campaign, locations };
    }
    case 'about':
      return fact(other.id);
    case 'subject':
      return fact(ref.id);
    case 'before':
      return beat(ref.id, other.id);
    case 'after':
      return beat(other.id, ref.id);
    case 'cited':
      return campaign;
  }
}

/** O marco `beat` depende de `other`, direto ou passando por outros? */
function needs(campaign: Campaign, beat: string, other: string): boolean {
  const seen = new Set<string>();
  const pending = [beat];
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    const requires = campaign.beats.find((b) => b.id === id)?.requires ?? [];
    if (requires.includes(other)) {
      return true;
    }
    seen.add(id);
    pending.push(...requires.filter((next) => !seen.has(next)));
  }
  return false;
}

/**
 * Quem cita o item em condições, regras, ações e conversas. "Cita" quer dizer que renomear o item mudaria aquele lugar:
 * é o mesmo percurso do renomear, então as duas coisas não podem discordar.
 */
function citing(campaign: Campaign, ref: ItemRef): ItemEntry[] {
  const probe: Rename = { kind: ref.kind, from: ref.id, to: '\u0000' };
  const changes = <T>(value: T, rename: (v: T, r: Rename) => T): boolean =>
    JSON.stringify(rename(value, probe)) !== JSON.stringify(value);
  const cites = <T>(kind: ItemKind, list: readonly T[], test: (item: T) => boolean): ItemEntry[] =>
    entriesOf(campaign, kind).filter((e) => {
      const item = list[e.position];
      const itself = kind === ref.kind && e.id === ref.id;
      return !itself && item !== undefined && test(item);
    });
  return [
    ...cites('npc', campaign.npcs, (n) =>
      (n.talk?.topics ?? []).some((t) => t.when.some((c) => changes(c, renameInCondition))),
    ),
    ...cites('beat', campaign.beats, (b) =>
      [...b.activate_when, ...b.complete_when].some((c) => changes(c, renameInCondition)),
    ),
    ...cites('fact', campaign.facts, (f) =>
      f.reveal_when.some((c) => changes(c, renameInCondition)),
    ),
    ...cites('rule', campaign.rules, (r) => changes(r, renameInRule)),
    ...cites('action', campaign.actions, (a) => changes(a, renameInAction)),
  ];
}

/**
 * Dá para ligar `from` a `to` arrastando no mapa? Dois locais que ainda não têm caminho de ida e volta, ou dois marcos sem
 * fechar uma roda (um marco que espera por si mesmo nunca começa).
 */
export function canLink(campaign: Campaign, from: ItemRef, to: ItemRef): boolean {
  if (from.kind !== to.kind || from.id === to.id) {
    return false;
  }
  if (from.kind === 'location') {
    const goes = (a: string, b: string): boolean =>
      campaign.locations.find((l) => l.id === a)?.connections.includes(b) === true;
    return !(goes(from.id, to.id) && goes(to.id, from.id));
  }
  return (
    from.kind === 'beat' &&
    campaign.beats.find((b) => b.id === to.id)?.requires.includes(from.id) === false &&
    !needs(campaign, from.id, to.id)
  );
}

/**
 * A campanha com `to` ligado a `from`: o NPC passa a estar no local ou na facção, os dois locais ganham caminho de ida
 * e volta, o fato passa a falar de `from`, o marco `to` passa a vir depois de `from`. Um par que não se liga, ou um item
 * com ele mesmo, devolve a mesma campanha.
 */
export function linkItems(campaign: Campaign, from: ItemRef, to: ItemRef): Campaign {
  const change = <T extends { id: string }>(list: T[], id: string, patch: (item: T) => T): T[] =>
    list.map((item) => (item.id === id ? patch(item) : item));
  const plus = (ids: string[], id: string): string[] => (ids.includes(id) ? ids : [...ids, id]);
  if (from.kind === to.kind && from.id === to.id) {
    return campaign;
  }
  if (to.kind === 'npc' && from.kind === 'location') {
    const npcs = change(campaign.npcs, to.id, (n) => ({ ...n, location_id: from.id }));
    return { ...campaign, npcs };
  }
  if (to.kind === 'npc' && from.kind === 'faction') {
    const npcs = change(campaign.npcs, to.id, (n) => ({ ...n, faction_id: from.id }));
    return { ...campaign, npcs };
  }
  if (to.kind === 'location' && from.kind === 'location') {
    const there = change(campaign.locations, from.id, (l) => ({
      ...l,
      connections: plus(l.connections, to.id),
    }));
    const locations = change(there, to.id, (l) => ({
      ...l,
      connections: plus(l.connections, from.id),
    }));
    return { ...campaign, locations };
  }
  if (to.kind === 'fact' && SUBJECTS.includes(from.kind)) {
    return { ...campaign, facts: change(campaign.facts, to.id, (f) => ({ ...f, about: from.id })) };
  }
  if (to.kind === 'beat' && from.kind === 'beat') {
    const beats = change(campaign.beats, to.id, (b) => ({
      ...b,
      requires: plus(b.requires, from.id),
    }));
    return { ...campaign, beats };
  }
  return campaign;
}
