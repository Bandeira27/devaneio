import type {
  Beat,
  Campaign,
  FactDef,
  Faction,
  Location,
  LoreEntry,
  Npc,
  Resource,
  SheetField,
} from '@contract/api_responses';
import { slugify, uniqueId } from './names';
import {
  renameInCondition,
  renameInAction,
  renameInRule,
  type Condition,
  type ItemKind,
  type Rename,
} from './references';

export type { Condition, ItemKind };

/**
 * As edições de uma campanha no editor, como funções puras: cada uma devolve uma campanha nova e nunca muda a que
 * recebeu. O servidor é quem valida; aqui só se mantém a campanha coerente com o que o autor faz (renomear um id
 * atualiza as referências, remover um item tira o que apontava para ele).
 */

/** Uma campanha em branco: um local de partida e nada mais. */
export function emptyCampaign(id: string, title: string): Campaign {
  return {
    schema_version: 1,
    id,
    title,
    premise: '',
    rules_id: 'default',
    narration_id: 'pt-br',
    start_location_id: 'inicio',
    resources: [],
    rules: [],
    actions: [],
    sheet: [],
    starting_kit: [],
    test_skills: [],
    dice_animation: true,
    locations: [location('inicio', 'Início')],
    factions: [],
    npcs: [],
    beats: [],
    facts: [],
    lore: [],
  };
}

/** Um local novo, sem ligações. */
export function location(id: string, name: string): Location {
  return { id, name, description: '', connections: [], private_notes: [] };
}

/** Uma facção nova. */
export function faction(id: string, name: string): Faction {
  return { id, name, description: '', goals: [], private_notes: [] };
}

/** Um NPC novo, sem local nem facção. */
export function npc(id: string, name: string): Npc {
  return {
    id,
    name,
    description: '',
    location_id: null,
    faction_id: null,
    private_notes: [],
    attributes: {},
    disposition: 0,
    weapon_id: null,
    resources: {},
    talk: null,
    death_mark: false,
  };
}

/** Um marco novo, sem requisitos nem condições (só se ativa e se conclui pelo anfitrião). */
export function beat(id: string, title: string): Beat {
  return {
    id,
    title,
    description: '',
    requires: [],
    activate_when: [],
    complete_when: [],
    private_notes: [],
  };
}

/** Um fato novo, sem assunto nem condição de revelar (só o anfitrião o revela). */
export function fact(id: string, text: string): FactDef {
  return { id, text, about: null, reveal_when: [] };
}

/** Os tetos de uma crônica, os mesmos do servidor (`MAX_LORE_*`): o que passar deles ele recusa. */
export const LORE_LIMITS = { pages: 20, title: 80, text: 2000 } as const;

/** Uma página nova da crônica, em branco: o jogador a lê no Livro, então o autor escreve o texto. */
export function lorePage(id: string, title: string): LoreEntry {
  return { id, title, text: '' };
}

/** Os tetos da ficha, os mesmos do servidor (`schema/sheet.py`): o que passar deles ele recusa. */
export const SHEET_LIMITS = {
  fields: 12,
  text: 80,
  note: 1000,
  options: 12,
  option: 40,
  kit: 20,
  item: 40,
} as const;

/** Um campo novo da ficha: texto curto que todos veem. */
export function sheetField(id: string, name: string): SheetField {
  return {
    id,
    name,
    description: '',
    kind: 'text',
    options: [],
    max_length: null,
    visible_to: 'all',
  };
}

/**
 * O campo trocado de tipo, coerente com o servidor: a escolha tem opções e não tem tamanho; o texto não tem opções e
 * seu tamanho não passa do teto do tipo novo.
 */
export function withSheetKind(field: SheetField, kind: SheetField['kind']): SheetField {
  if (kind === 'choice') {
    return { ...field, kind, max_length: null };
  }
  const max = field.max_length === null ? null : Math.min(field.max_length, SHEET_LIMITS[kind]);
  return { ...field, kind, options: [], max_length: max };
}

/** Um recurso novo: de 0 a 10, começa em 0, todos veem. */
export function resource(id: string, name: string): Resource {
  return { id, name, description: '', min: 0, max: 10, default: 0, visible_to: 'all' };
}

/** Os ids do tipo: um id novo não pode repetir nenhum deles. */
export function idsOf(campaign: Campaign, kind: ItemKind): string[] {
  const lists = {
    location: campaign.locations,
    npc: campaign.npcs,
    faction: campaign.factions,
    beat: campaign.beats,
    fact: campaign.facts,
    lore: campaign.lore,
    resource: campaign.resources,
    rule: campaign.rules,
    action: campaign.actions,
    sheet: campaign.sheet,
  };
  return lists[kind].map((item) => item.id);
}

/** O formato do nome de um recurso nas fórmulas: maiúsculas sem acento, números e `_`, começando por letra. */
export const FORMULA_NAME = /^[A-Z][A-Z0-9_]*$/;

/**
 * O nome de um recurso nas fórmulas, a partir do nome que o autor lê ("Pontos de Fé" vira `PONTOS_DE_FE`), no
 * formato de `FORMULA_NAME`. Sem nada aproveitável, `RECURSO`.
 */
export function formulaName(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24)
    .replace(/_+$/g, '');
  if (base === '') {
    return 'RECURSO';
  }
  return /^[0-9]/.test(base) ? `R_${base}` : base;
}

/** Os tipos que o `about` de um fato nunca cita (ele fala de local, NPC, facção ou marco). */
const NOT_ABOUT: readonly ItemKind[] = ['fact', 'lore', 'resource', 'rule', 'action', 'sheet'];

/** O id de um item sem nome aproveitável. */
const ID_FALLBACK: Record<Exclude<ItemKind, 'resource'>, string> = {
  location: 'location',
  npc: 'npc',
  faction: 'faction',
  beat: 'beat',
  fact: 'fact',
  lore: 'pagina',
  rule: 'regra',
  action: 'acao',
  sheet: 'campo',
};

/**
 * Um id livre para um item do tipo, a partir do nome ("Vila Velha" vira `vila-velha`, `vila-velha-2`...; um recurso,
 * `ESTRESSE`, `ESTRESSE_2`). `reserved` são ids que o item também não pode tomar (de um recurso, os atributos e
 * recursos do sistema).
 */
export function freeId(
  campaign: Campaign,
  kind: ItemKind,
  name: string,
  ignore?: string,
  reserved: readonly string[] = [],
): string {
  const taken = [...idsOf(campaign, kind).filter((id) => id !== ignore), ...reserved];
  if (kind === 'resource') {
    return uniqueId(formulaName(name), taken, '_');
  }
  return uniqueId(slugify(name, ID_FALLBACK[kind]), taken);
}

/**
 * O nome padrão de um item novo, diferente dos que já existem ("Novo recurso", "Novo recurso 2"...). Dois iguais não se
 * distinguem na lista, e em recursos o servidor recusa: o autor veria um erro por algo que não escreveu.
 */
export function freshName(items: readonly { name: string }[], base: string): string {
  const taken = new Set(items.map((item) => item.name.trim().toLowerCase()));
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) {
    name = `${base} ${n}`;
  }
  return name;
}

/** Acrescenta um local; sem nome, com o padrão (vale para todos os `add...`). */
export function addLocation(
  campaign: Campaign,
  name = freshName(campaign.locations, 'Novo local'),
): Campaign {
  const id = freeId(campaign, 'location', name);
  return { ...campaign, locations: [...campaign.locations, location(id, name)] };
}

/** Acrescenta um NPC. */
export function addNpc(campaign: Campaign, name = freshName(campaign.npcs, 'Novo NPC')): Campaign {
  const id = freeId(campaign, 'npc', name);
  return { ...campaign, npcs: [...campaign.npcs, npc(id, name)] };
}

/** Acrescenta um marco. */
export function addBeat(
  campaign: Campaign,
  title = freshName(
    campaign.beats.map((b) => ({ name: b.title })),
    'Novo marco',
  ),
): Campaign {
  const id = freeId(campaign, 'beat', title);
  return { ...campaign, beats: [...campaign.beats, beat(id, title)] };
}

/** Acrescenta um fato. */
export function addFact(
  campaign: Campaign,
  text = freshName(
    campaign.facts.map((f) => ({ name: f.text })),
    'Novo fato',
  ),
): Campaign {
  const id = freeId(campaign, 'fact', text);
  return { ...campaign, facts: [...campaign.facts, fact(id, text)] };
}

/** Acrescenta uma página à crônica. */
export function addLore(
  campaign: Campaign,
  title = freshName(
    campaign.lore.map((l) => ({ name: l.title })),
    'Nova página',
  ),
): Campaign {
  const id = freeId(campaign, 'lore', title);
  return { ...campaign, lore: [...campaign.lore, lorePage(id, title)] };
}

/** Acrescenta um campo à ficha do personagem. */
export function addSheetField(
  campaign: Campaign,
  name = freshName(campaign.sheet, 'Novo campo'),
): Campaign {
  const id = freeId(campaign, 'sheet', name);
  return { ...campaign, sheet: [...campaign.sheet, sheetField(id, name)] };
}

/** Acrescenta um recurso; `reserved` são os nomes do sistema que ele não pode repetir. */
export function addResource(
  campaign: Campaign,
  name = freshName(campaign.resources, 'Novo recurso'),
  reserved: readonly string[] = [],
): Campaign {
  const id = freeId(campaign, 'resource', name, undefined, reserved);
  return { ...campaign, resources: [...campaign.resources, resource(id, name)] };
}

/** Acrescenta uma facção. */
export function addFaction(
  campaign: Campaign,
  name = freshName(campaign.factions, 'Nova facção'),
): Campaign {
  const id = freeId(campaign, 'faction', name);
  return { ...campaign, factions: [...campaign.factions, faction(id, name)] };
}

/** Troca o item da posição `index` de uma lista. */
export function replaceAt<T>(list: readonly T[], index: number, item: T): T[] {
  return list.map((current, i) => (i === index ? item : current));
}

/** Move o item uma posição para cima (`-1`) ou para baixo (`1`); nas pontas não faz nada. */
export function moveAt<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (target < 0 || target >= list.length) {
    return [...list];
  }
  const copy = [...list];
  const [moved] = copy.splice(index, 1);
  copy.splice(target, 0, moved as T);
  return copy;
}

/**
 * Renomeia o id de um item e atualiza tudo que o citava: ligações dos locais, local de partida, local e facção dos NPCs,
 * `about` dos fatos, requisitos dos marcos, as condições em qualquer nível, as regras (gatilho, condições e efeitos) e,
 * para um recurso, os valores iniciais dos NPCs e as fórmulas das regras.
 */
export function renameId(campaign: Campaign, kind: ItemKind, from: string, to: string): Campaign {
  if (from === to) {
    return campaign;
  }
  const r: Rename = { kind, from, to };
  const swap = (id: string): string => (id === from ? to : id);
  const swapNullable = (id: string | null): string | null => (id === null ? null : swap(id));
  const conditions = (list: Condition[]): Condition[] => list.map((c) => renameInCondition(c, r));
  const own = <T extends { id: string }>(list: T[], wanted: ItemKind): T[] =>
    kind === wanted ? list.map((item) => (item.id === from ? { ...item, id: to } : item)) : list;
  const startValues = (values: Record<string, number>): Record<string, number> =>
    kind === 'resource'
      ? Object.fromEntries(Object.entries(values).map(([id, value]) => [swap(id), value]))
      : values;
  return {
    ...campaign,
    start_location_id:
      kind === 'location' ? swap(campaign.start_location_id) : campaign.start_location_id,
    resources: own(campaign.resources, 'resource'),
    locations: own(campaign.locations, 'location').map((l) =>
      kind === 'location' ? { ...l, connections: l.connections.map(swap) } : l,
    ),
    factions: own(campaign.factions, 'faction'),
    npcs: own(campaign.npcs, 'npc').map((n) => ({
      ...n,
      location_id: kind === 'location' ? swapNullable(n.location_id) : n.location_id,
      faction_id: kind === 'faction' ? swapNullable(n.faction_id) : n.faction_id,
      resources: startValues(n.resources),
      // As condições dos tópicos citam locais, NPCs e marcos como as dos marcos e dos fatos.
      talk:
        n.talk === null
          ? null
          : {
              ...n.talk,
              topics: n.talk.topics.map((t) => ({ ...t, when: conditions(t.when) })),
            },
    })),
    beats: own(campaign.beats, 'beat').map((b) => ({
      ...b,
      requires: kind === 'beat' ? b.requires.map(swap) : b.requires,
      activate_when: conditions(b.activate_when),
      complete_when: conditions(b.complete_when),
    })),
    lore: own(campaign.lore, 'lore'),
    sheet: own(campaign.sheet, 'sheet'),
    facts: own(campaign.facts, 'fact').map((f) => ({
      ...f,
      // `about` só cita local, NPC, facção ou marco (`NOT_ABOUT` são os outros tipos); ids iguais em tipos diferentes são ambíguos
      about: f.about === null || NOT_ABOUT.includes(kind) ? f.about : swap(f.about),
      reveal_when: conditions(f.reveal_when),
    })),
    actions: own(campaign.actions, 'action').map((item) => renameInAction(item, r)),
    rules: own(campaign.rules, 'rule').map((item) => ({
      ...renameInRule(item, r),
      // A confirmação de um ciclo cita as regras dele pelo id.
      cycle_ack:
        kind === 'rule' && item.cycle_ack !== null
          ? { ...item.cycle_ack, cycle: item.cycle_ack.cycle.map(swap) as [string, ...string[]] }
          : item.cycle_ack,
    })),
  };
}

/**
 * Remove um item e tira o que apontava para ele: ligações para o local, local ou facção dos NPCs (ficam sem), o
 * `about` dos fatos, os requisitos dos marcos e, de um recurso, os valores iniciais dos NPCs. Condições e regras que
 * citam o item ficam como estão: o validador as aponta e o autor decide o que fazer.
 */
export function removeItem(campaign: Campaign, kind: ItemKind, id: string): Campaign {
  const keep = <T extends { id: string }>(list: T[], wanted: ItemKind): T[] =>
    kind === wanted ? list.filter((item) => item.id !== id) : list;
  const locations = keep(campaign.locations, 'location').map((l) =>
    kind === 'location' ? { ...l, connections: l.connections.filter((c) => c !== id) } : l,
  );
  return {
    ...campaign,
    start_location_id:
      kind === 'location' && campaign.start_location_id === id
        ? (locations[0]?.id ?? '')
        : campaign.start_location_id,
    resources: keep(campaign.resources, 'resource'),
    rules: keep(campaign.rules, 'rule'),
    actions: keep(campaign.actions, 'action'),
    locations,
    factions: keep(campaign.factions, 'faction'),
    npcs: keep(campaign.npcs, 'npc').map((n) => ({
      ...n,
      location_id: kind === 'location' && n.location_id === id ? null : n.location_id,
      faction_id: kind === 'faction' && n.faction_id === id ? null : n.faction_id,
      resources:
        kind === 'resource'
          ? Object.fromEntries(Object.entries(n.resources).filter(([key]) => key !== id))
          : n.resources,
    })),
    beats: keep(campaign.beats, 'beat').map((b) => ({
      ...b,
      requires: kind === 'beat' ? b.requires.filter((r) => r !== id) : b.requires,
    })),
    lore: keep(campaign.lore, 'lore'),
    sheet: keep(campaign.sheet, 'sheet'),
    facts: keep(campaign.facts, 'fact').map((f) => ({
      ...f,
      about: !NOT_ABOUT.includes(kind) && f.about === id ? null : f.about,
    })),
  };
}

/** Um texto de várias linhas vira a lista de linhas não vazias (as notas e as metas se escrevem uma por linha). */
export function toLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

/** O contrário de `toLines`: a lista vira um texto, uma linha por item. */
export function fromLines(lines: readonly string[]): string {
  return lines.join('\n');
}

/** Uma condição que combina outras (`any`, `all`, `not`); a árvore delas está em `condition-tree.ts`. */
export type CombinedCondition = Extract<Condition, { kind: 'any' | 'all' | 'not' }>;

/** Uma condição simples, de uma linha. */
export type EditableCondition = Exclude<Condition, CombinedCondition>;

/** O tipo de uma condição simples. */
export type ConditionKind = EditableCondition['kind'];

/** O que uma condição nova pode citar além da campanha: ids do sistema, e o dono da lista, que não se cita a si mesmo. */
export interface Citable {
  skills?: readonly string[];
  /** Os recursos que todos veem, do sistema e da campanha. */
  resources?: readonly string[];
  attributes?: readonly string[];
  /** Os itens que um personagem pode carregar. */
  items?: readonly string[];
  own?: Own;
}

/** O marco ou o fato dono de uma lista de condições. */
export interface Own {
  beat?: string;
  fact?: string;
}

/**
 * A condição padrão de um tipo: aponta para o primeiro item que existe (para marco e fato, o primeiro que não é o dono da
 * lista) ou fica vazia, e o validador avisa.
 */
export function defaultCondition(
  kind: ConditionKind,
  campaign: Campaign,
  { skills = [], resources = [], attributes = [], items = [], own = {} }: Citable = {},
): EditableCondition {
  const beat = (): string => campaign.beats.find((b) => b.id !== own.beat)?.id ?? '';
  switch (kind) {
    case 'at_location':
      return { kind, location_id: campaign.locations[0]?.id ?? '' };
    case 'npc_down':
    case 'npc_hostile':
      return { kind, npc_id: campaign.npcs[0]?.id ?? '' };
    case 'beat_active':
    case 'beat_done':
    case 'beat_failed':
      return { kind, beat_id: beat() };
    case 'fact_revealed':
      return { kind, fact_id: campaign.facts.find((f) => f.id !== own.fact)?.id ?? '' };
    case 'carries_item':
      return { kind, who: 'any_character', item: items[0] ?? '' };
    case 'attribute_at_least':
    case 'attribute_at_most':
      return { kind, who: 'any_character', attribute: attributes[0] ?? '', value: 1 };
    case 'turn_at_least':
      return { kind, turn: 1 };
    case 'check_passed':
      return { kind, skill_id: skills[0] ?? '', location_id: null };
    case 'resource_at_least':
    case 'resource_at_most':
      return { kind, who: 'any_character', npc_id: null, resource: resources[0] ?? '', value: 1 };
  }
}
