import type { Campaign } from '@contract/api_responses';
import { entriesOf, type ItemEntry } from './campaign-index';

/**
 * O mapa do Mundo: onde fica cada cartão e por onde passa cada linha, calculado da campanha e nunca gravado nela. Funções
 * puras e sem sorteio: a mesma campanha dá sempre o mesmo mapa. As medidas são em `rem`; quem desenha é o editor.
 */

/** Um item no mapa: o canto de cima à esquerda do cartão, o que se lê nele e a que ele se liga. */
export interface MapCard extends ItemEntry {
  x: number;
  y: number;
  note: string;
  links: string[];
}

/** A ponta de seta de uma linha: onde ela encosta e para que lado aponta. */
export interface MapArrow {
  x: number;
  y: number;
  turn: 'left' | 'right' | 'up' | 'down';
}

/** Uma linha entre dois cartões; `d` é o traço SVG. */
export interface MapLine {
  /** O item de cada ponta, como `tipo:id`: um marco e um fato podem ter o mesmo id. */
  from: string;
  to: string;
  style: 'way' | 'oneway' | 'order' | 'reveals';
  d: string;
  arrow: MapArrow | null;
}

/** Um mapa pronto para desenhar. */
export interface WorldMap {
  cards: MapCard[];
  lines: MapLine[];
  width: number;
  height: number;
  /** Onde começa a faixa do que não se alcança a partir do começo, ou `null` sem ela. */
  islandsTop: number | null;
}

/** O tamanho de um cartão, igual para todos: é o que garante que nenhum cubra outro. */
export const CARD = { width: 12, height: 5.25 };
/** O vão entre colunas (por onde passam as linhas), entre linhas e nas bordas. */
const GAP = { x: 5, y: 1.5, edge: 1.5 };
/** O respiro antes da faixa do que não se alcança, onde vai o título dela. */
const BAND = 3.5;
/** Quantas vezes se reordena cada coluna pela média dos vizinhos: mais que isso não muda quase nada. */
const PASSES = 12;
const NAMES = 2;

/** Um nó antes de ter lugar. A chave junta tipo e id: um marco e um fato podem ter o mesmo id. */
interface Node {
  entry: ItemEntry;
  note: string;
  column: number;
}
interface Pair {
  from: string;
  to: string;
  style: MapLine['style'];
}

const keyOf = (item: { kind: string; id: string }): string => `${item.kind}:${item.id}`;

// --- os dois mapas -------------------------------------------------------------------------

/** Os locais em colunas pela distância até o começo da campanha, com os caminhos e quem está em cada um. */
export function placesMap(campaign: Campaign): WorldMap {
  const entries = entriesOf(campaign, 'location');
  const byId = new Map(campaign.locations.map((l) => [l.id, l]));
  const waysOf = (id: string): string[] =>
    [...new Set(byId.get(id)?.connections)].filter((to) => byId.has(to) && to !== id);
  const pairs = campaign.locations.flatMap((l, i) =>
    waysOf(l.id).flatMap((to): Pair[] => {
      const back = waysOf(to).includes(l.id);
      const later = campaign.locations.findIndex((o) => o.id === to) > i;
      return back && !later
        ? [] // de ida e volta: uma linha só, a do que vem antes na lista
        : [{ from: key(l.id), to: key(to), style: back ? 'way' : 'oneway' }];
    }),
  );
  const start = byId.has(campaign.start_location_id)
    ? campaign.start_location_id
    : campaign.locations[0]?.id;
  const reached = start === undefined ? new Map<string, number>() : distances(start, waysOf);
  const nodeOf = (entry: ItemEntry, column: number): Node => ({
    entry,
    column,
    note: peopleOf(campaign, entry.id),
  });
  const main = entries.flatMap((e) => {
    const column = reached.get(e.id);
    return column === undefined ? [] : [nodeOf(e, column)];
  });
  const islands = islandsOf(
    entries.filter((e) => !reached.has(e.id)),
    (id) => [
      ...waysOf(id),
      ...campaign.locations.filter((l) => l.connections.includes(id)).map((l) => l.id),
    ],
  ).map((group) => group.map(({ entry, column }) => nodeOf(entry, column)));
  return draw(main, islands, pairs);
}

/** Os marcos na ordem em que se abrem e, ligados a eles, os fatos que revelam. */
export function plotMap(campaign: Campaign): WorldMap {
  const beats = new Map(campaign.beats.map((b) => [b.id, b]));
  const columns = new Map<string, number>();
  const columnOf = (id: string, path: readonly string[] = []): number => {
    const known = columns.get(id);
    if (known !== undefined) {
      return known;
    }
    if (path.includes(id)) {
      return 0; // uma roda vinda do arquivo: corta-se onde ela fecha
    }
    const before = (beats.get(id)?.requires ?? []).filter((r) => beats.has(r) && r !== id);
    const column = Math.max(0, ...before.map((r) => columnOf(r, [...path, id]) + 1));
    columns.set(id, column);
    return column;
  };
  const facts = entriesOf(campaign, 'fact').flatMap((entry) => {
    const by = revealers(campaign.facts[entry.position]?.reveal_when ?? []).filter((id) =>
      beats.has(id),
    );
    return by.length === 0 ? [] : [{ entry, by: [...new Set(by)] }];
  });
  const nodes: Node[] = [
    ...entriesOf(campaign, 'beat').map((entry) => ({
      entry,
      note: '',
      column: columnOf(entry.id),
    })),
    ...facts.map(({ entry, by }) => ({
      entry,
      note: '',
      column: Math.max(...by.map((id) => columnOf(id))) + 1,
    })),
  ];
  const pairs: Pair[] = [
    ...campaign.beats.flatMap((b) =>
      [...new Set(b.requires)]
        .filter((r) => beats.has(r) && r !== b.id)
        .map((r) => ({ from: `beat:${r}`, to: `beat:${b.id}`, style: 'order' as const })),
    ),
    ...facts.flatMap(({ entry, by }) =>
      by.map((id) => ({ from: `beat:${id}`, to: keyOf(entry), style: 'reveals' as const })),
    ),
  ];
  return draw(nodes, [], pairs);
}

const key = (id: string): string => `location:${id}`;

/** Quem está num local no começo: dois nomes e quantos faltam. */
function peopleOf(campaign: Campaign, id: string): string {
  const names = campaign.npcs.filter((n) => n.location_id === id).map((n) => n.name || n.id);
  const more = names.length > NAMES ? ` e mais ${names.length - NAMES}` : '';
  return names.slice(0, NAMES).join(', ') + more;
}

type Condition = Campaign['facts'][number]['reveal_when'][number];

/** Os marcos que, em algum ponto deles, ajudam a revelar: em qualquer grupo, mas não dentro de um "não". */
function revealers(conditions: readonly Condition[]): string[] {
  return conditions.flatMap((c) =>
    c.kind === 'beat_done' || c.kind === 'beat_active' || c.kind === 'beat_failed'
      ? [c.beat_id]
      : c.kind === 'any' || c.kind === 'all'
        ? revealers(c.of)
        : [],
  );
}

// --- as colunas ----------------------------------------------------------------------------

/** A quantos passos cada item está do começo, seguindo `next`. */
function distances(start: string, next: (id: string) => readonly string[]): Map<string, number> {
  const steps = new Map([[start, 0]]);
  const queue = [start];
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    for (const to of next(id)) {
      if (!steps.has(to)) {
        steps.set(to, (steps.get(id) ?? 0) + 1);
        queue.push(to);
      }
    }
  }
  return steps;
}

/** O que não se alcança, em grupos ligados entre si, do maior ao menor. */
function islandsOf(
  entries: readonly ItemEntry[],
  next: (id: string) => readonly string[],
): { entry: ItemEntry; column: number }[][] {
  const left = new Map(entries.map((e) => [e.id, e]));
  const groups: { entry: ItemEntry; column: number }[][] = [];
  for (const first of entries) {
    if (left.has(first.id)) {
      const steps = distances(first.id, (id) => next(id).filter((to) => left.has(to)));
      groups.push(
        [...steps].flatMap(([id, column]) => {
          const entry = left.get(id);
          left.delete(id);
          return entry ? [{ entry, column }] : [];
        }),
      );
    }
  }
  return groups.sort((a, b) => b.length - a.length);
}

/** Um lugar numa coluna: o de um cartão, ou o que uma linha comprida reserva para passar entre os cartões. */
interface Slot {
  key: string;
  column: number;
}

/**
 * Os lugares de um grupo e os trechos de linha entre colunas vizinhas. Uma linha que pula colunas ganha um lugar em cada uma
 * do meio (`stops`, por linha): sem isso ela passaria por trás dos cartões de lá e pareceria não existir.
 */
function slotsOf(
  nodes: readonly Node[],
  pairs: readonly Pair[],
): { slots: Slot[]; steps: Pair[]; stops: Map<Pair, string[]> } {
  const used = [...new Set(nodes.map((n) => n.column))].sort((a, b) => a - b); // uma roda pode deixar coluna vazia
  const slots = nodes.map((n) => ({ key: keyOf(n.entry), column: used.indexOf(n.column) }));
  const columnOf = new Map(slots.map((s) => [s.key, s.column]));
  const stops = new Map<Pair, string[]>();
  const steps = pairs.flatMap((pair) => {
    const [from, to] = [columnOf.get(pair.from), columnOf.get(pair.to)];
    if (from === undefined || to === undefined) {
      return [];
    }
    const side = Math.sign(to - from);
    const between: string[] = [];
    for (let column = from + side; side !== 0 && column !== to; column += side) {
      const key = `${pair.from}>${pair.to}@${column}`;
      between.push(key);
      slots.push({ key, column });
    }
    stops.set(pair, between);
    const path = [pair.from, ...between, pair.to];
    return path.slice(1).map((key, i) => ({ ...pair, from: path[i] ?? '', to: key }));
  });
  return { slots, steps, stops };
}

/** As colunas com cada uma reordenada pela média dos vizinhos, ficando com a ordem que menos cruza linhas. */
function ordered(slots: readonly Slot[], pairs: readonly Pair[]): string[][] {
  let columns: string[][] = [];
  const columnOf = new Map<string, number>();
  for (const { key: k, column } of slots) {
    (columns[column] ??= []).push(k);
    columnOf.set(k, column);
  }
  columns = Array.from(columns, (column) => column ?? []);
  const near = new Map<string, string[]>();
  for (const { from, to } of pairs) {
    near.set(from, [...(near.get(from) ?? []), to]);
    near.set(to, [...(near.get(to) ?? []), from]);
  }
  let best = columns;
  let least = crossings(columns, pairs);
  for (let pass = 0; pass < PASSES && least > 0; pass++) {
    const row = rowsOf(columns);
    const side = pass % 2 === 0 ? -1 : 1;
    const order = columns.map((_, i) => i);
    const next = [...columns];
    for (const i of side < 0 ? order : order.reverse()) {
      const weight = new Map(
        (columns[i] ?? []).map((k) => {
          const rows = (near.get(k) ?? [])
            .filter((other) => columnOf.get(other) === i + side)
            .map((other) => row.get(other) ?? 0);
          const mean = rows.reduce((sum, r) => sum + r, 0) / rows.length;
          return [k, rows.length === 0 ? (row.get(k) ?? 0) : mean];
        }),
      );
      next[i] = [...(columns[i] ?? [])].sort((a, b) => (weight.get(a) ?? 0) - (weight.get(b) ?? 0));
      next[i].forEach((k, r) => row.set(k, r));
    }
    columns = next;
    const count = crossings(columns, pairs);
    if (count < least) {
      [best, least] = [columns, count];
    }
  }
  return best;
}

function rowsOf(columns: readonly (readonly string[])[]): Map<string, number> {
  return new Map(columns.flatMap((column) => column.map((k, r): [string, number] => [k, r])));
}

/** Quantos pares de linhas se cruzam entre colunas vizinhas. */
function crossings(columns: readonly (readonly string[])[], pairs: readonly Pair[]): number {
  const place = new Map(
    columns.flatMap((column, c) => column.map((k, r): [string, [number, number]] => [k, [c, r]])),
  );
  const between = new Map<number, [number, number][]>();
  for (const { from, to } of pairs) {
    const [a, b] = [place.get(from), place.get(to)];
    if (a && b && Math.abs(a[0] - b[0]) === 1) {
      const [left, right] = a[0] < b[0] ? [a, b] : [b, a];
      between.set(left[0], [...(between.get(left[0]) ?? []), [left[1], right[1]]]);
    }
  }
  let count = 0;
  for (const lines of between.values()) {
    lines.forEach((p, i) => {
      for (const q of lines.slice(i + 1)) {
        count += (p[0] - q[0]) * (p[1] - q[1]) < 0 ? 1 : 0;
      }
    });
  }
  return count;
}

// --- o desenho -----------------------------------------------------------------------------

interface Spot {
  x: number;
  y: number;
}

/** De um cartão ao vizinho da coluna ou da fileira. */
const STEP = { x: CARD.width + GAP.x, y: CARD.height + GAP.y };

/** Põe os grupos um embaixo do outro: o principal, os que se ligam entre si e, em linhas, os que não se ligam a nada. */
function draw(
  main: readonly Node[],
  islands: readonly (readonly Node[])[],
  pairs: readonly Pair[],
): WorldMap {
  const spots = new Map<string, Spot>();
  const stops = new Map<Pair, string[]>();
  /** Um grupo a partir de `top`, com as colunas curtas centradas; devolve onde ele acaba. */
  const put = (nodes: readonly Node[], top: number): number => {
    const { slots, steps, stops: between } = slotsOf(nodes, pairs);
    between.forEach((keys, pair) => stops.set(pair, keys));
    const columns = ordered(slots, steps);
    const tallest = Math.max(0, ...columns.map((c) => c.length));
    columns.forEach((column, c) =>
      column.forEach((k, r) => {
        const shift = ((tallest - column.length) * STEP.y) / 2;
        spots.set(k, { x: GAP.edge + c * STEP.x, y: top + shift + r * STEP.y });
      }),
    );
    return top + tallest * STEP.y;
  };
  let bottom = put(main, GAP.edge);
  const islandsTop = islands.length > 0 ? bottom + BAND - GAP.y : null;
  if (islandsTop !== null) {
    bottom = islandsTop;
    for (const group of islands.filter((g) => g.length > 1)) {
      bottom = put(group, bottom);
    }
    const loose = islands.filter((g) => g.length === 1).flat();
    const across = Math.max(3, ...[...spots.values()].map((s) => (s.x - GAP.edge) / STEP.x + 1));
    loose.forEach((node, i) =>
      spots.set(keyOf(node.entry), {
        x: GAP.edge + (i % across) * STEP.x,
        y: bottom + Math.floor(i / across) * STEP.y,
      }),
    );
    bottom += Math.ceil(loose.length / across) * STEP.y;
  }
  const nodes = [...main, ...islands.flat()];
  const labels = new Map(nodes.map((n) => [keyOf(n.entry), n.entry.label]));
  return {
    cards: nodes.map((node) => {
      const k = keyOf(node.entry);
      const others = pairs.flatMap((p) => (p.from === k ? [p.to] : p.to === k ? [p.from] : []));
      return {
        ...node.entry,
        ...(spots.get(k) ?? { x: 0, y: 0 }),
        note: node.note,
        links: others.map((other) => labels.get(other) ?? ''),
      };
    }),
    lines: pairs.flatMap((pair) => {
      const [a, b] = [spots.get(pair.from), spots.get(pair.to)];
      return a && b
        ? [
            {
              from: pair.from,
              to: pair.to,
              style: pair.style,
              ...route(
                a,
                (stops.get(pair) ?? []).flatMap((k) => spots.get(k) ?? []),
                b,
                pair.style === 'oneway',
              ),
            },
          ]
        : [];
    }),
    width: Math.max(0, ...[...spots.values()].map((s) => s.x + CARD.width + GAP.edge)),
    height: nodes.length === 0 ? 0 : bottom - GAP.y + GAP.edge,
    islandsTop,
  };
}

/**
 * O caminho de um cartão a outro: pelos lados, passando reto pelos lugares reservados (`stops`) nas colunas do meio; na mesma
 * coluna, reto entre vizinhos, ou por fora dela se há outros no meio.
 */
function route(
  a: Spot,
  stops: readonly Spot[],
  b: Spot,
  arrow: boolean,
): { d: string; arrow: MapArrow | null } {
  const middle = (s: Spot): number => s.y + CARD.height / 2;
  if (a.x !== b.x) {
    const right = a.x < b.x;
    const near = (s: Spot): number => (right ? s.x : s.x + CARD.width);
    const far = (s: Spot): number => (right ? s.x + CARD.width : s.x);
    let d = `M${far(a)} ${middle(a)}`;
    let last = a;
    for (const next of [...stops, b]) {
      const bend = (near(next) - far(last)) / 2;
      d += `C${far(last) + bend} ${middle(last)} ${near(next) - bend} ${middle(next)} ${near(next)} ${middle(next)}`;
      d += next === b ? '' : `L${far(next)} ${middle(next)}`;
      last = next;
    }
    return {
      d,
      arrow: arrow ? { x: near(b), y: middle(b), turn: right ? 'right' : 'left' } : null,
    };
  }
  const down = a.y < b.y;
  if (Math.abs(a.y - b.y) <= STEP.y + 0.01) {
    const x = a.x + CARD.width / 2;
    const [y1, y2] = down ? [a.y + CARD.height, b.y] : [a.y, b.y + CARD.height];
    return {
      d: `M${x} ${y1}L${x} ${y2}`,
      arrow: arrow ? { x, y: y2, turn: down ? 'down' : 'up' } : null,
    };
  }
  const x = a.x + CARD.width;
  const out = x + GAP.edge * 1.2; // a curva chega a 3/4 disso: cabe na margem, mesmo na última coluna
  return {
    d: `M${x} ${middle(a)}C${out} ${middle(a)} ${out} ${middle(b)} ${x} ${middle(b)}`,
    arrow: arrow ? { x, y: middle(b), turn: 'left' } : null,
  };
}
