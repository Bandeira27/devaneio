import { Injectable, computed, signal } from '@angular/core';
import type { Action, Campaign, Rule } from '@contract/api_responses';
import {
  addBeat,
  addFact,
  addFaction,
  addLocation,
  addLore,
  addNpc,
  addResource,
  addSheetField,
  removeItem,
} from '@shared/game/campaign-edit';
import {
  renameInAction,
  renameInCondition,
  renameInRule,
  type Rename,
} from '@shared/game/references';
import { addAction } from '@shared/game/action-edit';
import { addRule, type Choices } from '@shared/game/rule-edit';
import type { IconName } from '@shared/ui/icon/icon';
import { vocabulary } from '../../features/editor/components/rule-vocabulary';
import type { EditorStore } from '../../features/editor/editor.store';
import { SYSTEM, VALE } from './campaign';

/** Os tipos que se escrevem no Mundo e os que se montam na Lógica. */
export type WorldKind = 'location' | 'npc' | 'faction' | 'beat' | 'fact' | 'lore';
export type LogicKind = 'resource' | 'sheet' | 'rule' | 'action';
export type Kind = WorldKind | LogicKind | 'campaign' | 'kit';

/** Um item da campanha: o tipo e o id. */
export interface Ref {
  kind: Kind;
  id: string;
}

/** Um item na tela: como se chama e, na lista de NPCs, onde está. */
export interface Entry extends Ref {
  label: string;
}

/** Um grupo de ligações do item aberto; `create` é o tipo que o "+ criar" dele faz nascer já ligado. */
export interface LinkGroup {
  title: string;
  items: Entry[];
  create?: WorldKind;
  createLabel?: string;
}

export const GROUPS: Record<
  'mundo' | 'logica',
  readonly { kind: WorldKind | LogicKind; title: string; one: string; icon: IconName }[]
> = {
  mundo: [
    { kind: 'location', title: 'Locais', one: 'local', icon: 'map' },
    { kind: 'npc', title: 'NPCs', one: 'NPC', icon: 'person' },
    { kind: 'faction', title: 'Facções', one: 'facção', icon: 'flag' },
    { kind: 'beat', title: 'Marcos', one: 'marco', icon: 'go' },
    { kind: 'fact', title: 'Fatos', one: 'fato', icon: 'info' },
    { kind: 'lore', title: 'Crônica', one: 'página', icon: 'book' },
  ],
  logica: [
    { kind: 'rule', title: 'Regras', one: 'regra', icon: 'scroll' },
    { kind: 'action', title: 'Ações', one: 'ação', icon: 'attack' },
    { kind: 'resource', title: 'Recursos', one: 'recurso', icon: 'sheet' },
    { kind: 'sheet', title: 'Ficha', one: 'campo', icon: 'person' },
  ],
};

const ADD: Record<
  WorldKind | LogicKind,
  (c: Campaign, name: string | undefined, choices: Choices) => Campaign
> = {
  location: addLocation,
  npc: addNpc,
  faction: addFaction,
  beat: addBeat,
  fact: addFact,
  lore: addLore,
  resource: (c, name) => addResource(c, name),
  sheet: (c, name) => addSheetField(c, name),
  rule: (c, name, choices) => addRule(c, choices, [], name),
  action: (c, name, choices) => addAction(c, choices, [], name),
};

/** O estado do protótipo: a campanha na memória, o item aberto e como a tela está. Nada é gravado. */
@Injectable()
export class Desk {
  readonly campaign = signal<Campaign>(VALE);
  readonly part = signal<'mundo' | 'logica'>('mundo');
  readonly view = signal<'lista' | 'mapa'>('lista');
  readonly layer = signal<'locais' | 'trama'>('locais');
  readonly open = signal<Ref>({ kind: 'location', id: 'taverna' });
  readonly query = signal('');
  readonly advanced = signal(false);
  readonly locked = signal(false);
  /** No celular, uma coluna por vez: o índice ou o item. */
  readonly pane = signal<'index' | 'item'>('index');
  readonly byPlace = signal(false);
  readonly linksOpen = signal(true);
  /** O seletor que já nasce no "criar" (só para a story abrir nesse estado). */
  readonly creating = signal('');

  readonly choices = computed<Choices>(() => ({
    campaign: this.campaign(),
    skills: SYSTEM.skills.map((s) => s.id),
    publicResources: this.campaign()
      .resources.filter((r) => r.visible_to === 'all')
      .map((r) => r.id),
    items: SYSTEM.weapons.map((w) => w.id),
  }));
  readonly words = computed(() => vocabulary(this.campaign(), SYSTEM));

  /** Quem está num local que não existe: o único erro que o protótipo conhece. */
  readonly problems = computed(() => {
    const places = new Set(this.campaign().locations.map((l) => l.id));
    return this.campaign()
      .npcs.filter((n) => n.location_id !== null && !places.has(n.location_id))
      .map((n) => ({
        ref: { kind: 'npc', id: n.id } as Ref,
        where: `NPC ${n.name}`,
        message: `o local "${n.location_id}" não existe mais.`,
      }));
  });

  entries(kind: Kind): Entry[] {
    const c = this.campaign();
    const named = (list: readonly { id: string; name: string }[]): Entry[] =>
      list.map((one) => ({ kind, id: one.id, label: one.name || '(sem nome)' }));
    switch (kind) {
      case 'location':
        return named(c.locations);
      case 'npc':
        return named(c.npcs);
      case 'faction':
        return named(c.factions);
      case 'beat':
        return c.beats.map((b) => ({ kind, id: b.id, label: b.title || '(sem título)' }));
      case 'fact':
        return c.facts.map((f) => ({ kind, id: f.id, label: f.text || '(sem texto)' }));
      case 'lore':
        return c.lore.map((l) => ({ kind, id: l.id, label: l.title || '(sem título)' }));
      case 'resource':
        return named(c.resources);
      case 'sheet':
        return named(c.sheet);
      case 'rule':
        return named(c.rules);
      case 'action':
        return named(c.actions);
      case 'kit':
        return [{ kind, id: 'kit', label: 'Kit inicial' }];
      case 'campaign':
        return [{ kind, id: c.id, label: c.title }];
    }
  }

  isOpen(ref: Ref): boolean {
    return this.open().kind === ref.kind && this.open().id === ref.id;
  }

  /** A campanha como foi gravada, para dizer se há algo por gravar. */
  readonly saved = signal<Campaign>(VALE);
  readonly dirty = computed(() => this.campaign() !== this.saved());
  /** O último item aberto em cada editor: trocar de editor e voltar não perde o lugar. */
  private readonly last: Partial<Record<'mundo' | 'logica', Ref>> = {};

  /** Troca de editor e devolve a pessoa ao item em que estava nele (ou ao primeiro que existe). */
  switchTo(part: 'mundo' | 'logica'): void {
    if (part === this.part()) {
      return;
    }
    this.last[this.part()] = this.open();
    this.part.set(part);
    const back = this.last[part];
    const alive = back && this.entries(back.kind).some((e) => e.id === back.id);
    const first = GROUPS[part].flatMap((g) => this.entries(g.kind))[0];
    this.open.set(
      alive ? back : (first ?? { kind: part === 'mundo' ? 'location' : 'rule', id: '' }),
    );
  }

  /** Abre um item no modo em que ele mora. */
  show(ref: Ref): void {
    const logic = ref.kind === 'kit' || GROUPS.logica.some((g) => g.kind === ref.kind);
    if (!logic && this.part() === 'logica') {
      this.view.set('lista');
    }
    this.switchTo(logic ? 'logica' : 'mundo');
    this.open.set({ kind: ref.kind, id: ref.id });
    this.pane.set('item');
  }

  /** Muda um item de uma lista da campanha. */
  patch(
    list: 'locations' | 'npcs' | 'factions' | 'beats' | 'facts' | 'lore' | 'resources' | 'sheet',
    id: string,
    patch: Record<string, unknown>,
  ): void {
    this.campaign.update((c) => ({
      ...c,
      [list]: (c[list] as { id: string }[]).map((one) =>
        one.id === id ? { ...one, ...patch } : one,
      ),
    }));
  }

  setRule(rule: Rule): void {
    this.campaign.update((c) => ({
      ...c,
      rules: c.rules.map((r) => (r.id === rule.id ? rule : r)),
    }));
  }

  setAction(action: Action): void {
    this.campaign.update((c) => ({
      ...c,
      actions: c.actions.map((a) => (a.id === action.id ? action : a)),
    }));
  }

  /** Cria um item (sem nome, com o de sempre) e devolve o id dele; não sai de onde a pessoa está. */
  create(kind: WorldKind | LogicKind, name?: string): string {
    const choices = this.choices();
    this.campaign.update((c) => ADD[kind](c, name, choices));
    return this.entries(kind).at(-1)?.id ?? '';
  }

  /** Cria um item já ligado ao que está aberto. */
  createLinked(kind: WorldKind, name: string): void {
    const from = this.open();
    const id = this.create(kind, name);
    if (from.kind === 'location' && kind === 'npc') {
      this.patch('npcs', id, { location_id: from.id });
    } else if (from.kind === 'location' && kind === 'location') {
      this.join(from.id, id);
    } else if (from.kind === 'faction' && kind === 'npc') {
      this.patch('npcs', id, { faction_id: from.id });
    } else if (kind === 'fact') {
      this.patch('facts', id, { about: from.id });
    } else if (from.kind === 'beat' && kind === 'beat') {
      this.patch('beats', id, { requires: [from.id] });
    }
  }

  private readonly removal = signal<{
    label: string;
    before: Campaign;
    after: Campaign;
    ref: Ref;
  } | null>(null);
  /** O que acabou de sair; some na mudança seguinte, para desfazer nunca levar junto o que veio depois. */
  readonly removed = computed(() => {
    const gone = this.removal();
    return gone !== null && gone.after === this.campaign() ? gone : null;
  });

  /** Traz de volta o que acabou de ser removido e o reabre. */
  undoRemove(): void {
    const gone = this.removed();
    if (gone) {
      this.campaign.set(gone.before);
      this.removal.set(null);
      this.show(gone.ref);
    }
  }

  /** Tira o item aberto (e solta o que apontava para ele) e abre o primeiro que sobrar do mesmo tipo. */
  remove(): void {
    const { kind, id } = this.open();
    if (kind === 'campaign' || kind === 'kit') {
      return;
    }
    const before = this.campaign();
    const label = this.entries(kind).find((e) => e.id === id)?.label ?? '';
    this.campaign.set(removeItem(before, kind, id));
    this.removal.set({ label, before, after: this.campaign(), ref: { kind, id } });
    this.open.set(this.entries(kind)[0] ?? { kind, id: '' });
  }

  /** Põe um marco depois de outro. */
  follow(beat: string, before: string): void {
    const now = this.campaign().beats.find((b) => b.id === beat)?.requires ?? [];
    this.patch('beats', beat, { requires: [...now, before] });
  }

  /** Liga dois locais, nos dois sentidos. */
  join(a: string, b: string): void {
    this.campaign.update((c) => ({
      ...c,
      locations: c.locations.map((l) => {
        const other = l.id === a ? b : l.id === b ? a : null;
        return other === null || l.connections.includes(other)
          ? l
          : { ...l, connections: [...l.connections, other] };
      }),
    }));
  }

  /** As regras, marcos e fatos que citam o item: trocar o id dele mudaria aquele lugar. */
  private citing(ref: Ref): Entry[] {
    if (!['location', 'npc', 'beat', 'fact', 'resource'].includes(ref.kind)) {
      return [];
    }
    const probe = { kind: ref.kind, from: ref.id, to: '\u0000' } as Rename;
    const c = this.campaign();
    const changes = <T>(value: T, rename: (v: T, r: Rename) => T): boolean =>
      JSON.stringify(rename(value, probe)) !== JSON.stringify(value);
    const beats = c.beats.filter((b) =>
      [...b.activate_when, ...b.complete_when].some((x) => changes(x, renameInCondition)),
    );
    const facts = c.facts.filter((f) => f.reveal_when.some((x) => changes(x, renameInCondition)));
    const rules = c.rules.filter((r) => changes(r, renameInRule));
    const actions = c.actions.filter((a) => changes(a, renameInAction));
    return [
      ...beats.map((b): Entry => ({ kind: 'beat', id: b.id, label: b.title })),
      ...facts.map((f): Entry => ({ kind: 'fact', id: f.id, label: f.text })),
      ...rules.map((r): Entry => ({ kind: 'rule', id: r.id, label: r.name })),
      ...actions.map((a): Entry => ({ kind: 'action', id: a.id, label: a.name })),
    ];
  }

  /** Tudo que se liga ao item aberto, em grupos. */
  readonly links = computed<LinkGroup[]>(() =>
    // Grupo vazio que não oferece nada a fazer é só ruído: não aparece.
    this.allLinks().filter(
      (g) => g.items.length > 0 || g.create !== undefined || g.title === 'Vem depois de',
    ),
  );
  private readonly allLinks = computed<LinkGroup[]>(() => {
    const c = this.campaign();
    const ref = this.open();
    const pick = (kind: WorldKind, keep: (id: string) => boolean): Entry[] =>
      this.entries(kind).filter((e) => keep(e.id));
    const about: LinkGroup = {
      title: 'Fatos sobre isto',
      items: pick('fact', (id) => c.facts.some((f) => f.id === id && f.about === ref.id)),
      create: 'fact',
      createLabel: 'fato',
    };
    const cited: LinkGroup = { title: 'Citado em', items: this.citing(ref) };
    switch (ref.kind) {
      case 'location':
        return [
          {
            title: 'NPCs aqui',
            items: pick('npc', (id) => c.npcs.some((n) => n.id === id && n.location_id === ref.id)),
            create: 'npc',
            createLabel: 'NPC',
          },
          {
            title: 'Caminhos',
            items: pick('location', (id) =>
              c.locations.some((l) => l.id === ref.id && l.connections.includes(id)),
            ),
            create: 'location',
            createLabel: 'local',
          },
          about,
          cited,
        ];
      case 'npc': {
        const one = c.npcs.find((n) => n.id === ref.id);
        return [
          { title: 'Onde está', items: pick('location', (id) => id === one?.location_id) },
          { title: 'Facção', items: pick('faction', (id) => id === one?.faction_id) },
          about,
          cited,
        ];
      }
      case 'faction':
        return [
          {
            title: 'Membros',
            items: pick('npc', (id) => c.npcs.some((n) => n.id === id && n.faction_id === ref.id)),
            create: 'npc',
            createLabel: 'NPC',
          },
          about,
        ];
      case 'beat': {
        const one = c.beats.find((b) => b.id === ref.id);
        return [
          { title: 'Vem depois de', items: pick('beat', (id) => !!one?.requires.includes(id)) },
          {
            title: 'Abre caminho para',
            items: pick('beat', (id) =>
              c.beats.some((b) => b.id === id && b.requires.includes(ref.id)),
            ),
            create: 'beat',
            createLabel: 'marco',
          },
          cited,
        ];
      }
      case 'fact': {
        const one = c.facts.find((f) => f.id === ref.id);
        const subject = (['location', 'npc', 'faction', 'beat'] as const).flatMap((kind) =>
          pick(kind, (id) => id === one?.about),
        );
        return [{ title: 'Sobre', items: subject }, cited];
      }
      default:
        return [];
    }
  });
}

/** O pouco do `EditorStore` que o roteiro de verdade usa, lido da mesa do protótipo (sem servidor, sem erros). */
export function storeOf(desk: Desk): Partial<EditorStore> {
  return {
    campaign: desk.campaign,
    rules: signal(SYSTEM),
    vocabulary: desk.words as unknown as EditorStore['vocabulary'],
    conditionChoices: desk.choices as unknown as EditorStore['conditionChoices'],
    eventsWithActor: () => SYSTEM.events_with_actor,
    errors: signal([]),
    errorAt: () => '',
    locked: desk.locked,
  } as unknown as Partial<EditorStore>;
}
