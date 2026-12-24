import type { Campaign } from '@contract/api_responses';
import type { ItemKind } from './references';

/**
 * Os itens da campanha como o editor os lista: nome e posição, a busca que atravessa todos os tipos e os NPCs por
 * local. Funções puras; quem desenha o índice é o editor.
 */

/** Um item numa lista do editor: o tipo, o id, a posição na lista da campanha e o nome que o autor reconhece. */
export interface ItemEntry {
  kind: ItemKind;
  id: string;
  position: number;
  label: string;
}

/** Os itens de um tipo que a busca achou. */
export interface FoundGroup {
  kind: ItemKind;
  items: ItemEntry[];
}

/** Os tipos na ordem em que a busca os mostra: primeiro o mundo, depois a lógica. */
const KINDS: readonly ItemKind[] = [
  'location',
  'npc',
  'faction',
  'beat',
  'fact',
  'lore',
  'rule',
  'action',
  'resource',
  'sheet',
];

/** Os itens de um tipo, na ordem da campanha; o que não tem nome aparece pelo id. */
export function entriesOf(campaign: Campaign, kind: ItemKind): ItemEntry[] {
  const entry = (item: { id: string }, position: number, name: string): ItemEntry => ({
    kind,
    id: item.id,
    position,
    label: name.trim() || item.id,
  });
  const named = (list: readonly { id: string; name: string }[]): ItemEntry[] =>
    list.map((item, i) => entry(item, i, item.name));
  switch (kind) {
    case 'location':
      return named(campaign.locations);
    case 'npc':
      return named(campaign.npcs);
    case 'faction':
      return named(campaign.factions);
    case 'beat':
      return campaign.beats.map((b, i) => entry(b, i, b.title));
    case 'fact':
      return campaign.facts.map((f, i) => entry(f, i, f.text));
    case 'lore':
      return campaign.lore.map((l, i) => entry(l, i, l.title));
    case 'rule':
      return named(campaign.rules);
    case 'action':
      return named(campaign.actions);
    case 'resource':
      return named(campaign.resources);
    case 'sheet':
      return named(campaign.sheet);
  }
}

/** Os itens cujo nome contém o texto, em qualquer tipo, sem ligar para acento nem maiúscula. Texto vazio não acha nada. */
export function searchCampaign(campaign: Campaign, text: string): FoundGroup[] {
  const wanted = plain(text.trim());
  if (wanted === '') {
    return [];
  }
  return KINDS.map((kind) => ({
    kind,
    items: entriesOf(campaign, kind).filter((e) => plain(e.label).includes(wanted)),
  })).filter((group) => group.items.length > 0);
}

/** Os NPCs por local, na ordem dos locais; quem não está em nenhum (ou está num que sumiu) vem no fim. */
export function byPlace(campaign: Campaign): { title: string; items: ItemEntry[] }[] {
  const npcs = entriesOf(campaign, 'npc');
  const placeOf = (entry: ItemEntry): string | null =>
    campaign.npcs[entry.position]?.location_id ?? null;
  const places = entriesOf(campaign, 'location');
  const known = new Set<string | null>(places.map((p) => p.id));
  return [
    ...places.map((p) => ({ title: p.label, items: npcs.filter((n) => placeOf(n) === p.id) })),
    { title: 'Sem local', items: npcs.filter((n) => !known.has(placeOf(n))) },
  ].filter((group) => group.items.length > 0);
}

function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}
