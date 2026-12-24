import { route } from './map-route';
import { BAND, CARD, GAP, STEP, type MapCard, type WorldMap } from './world-map';

/**
 * O mapa depois de uma edição: cada cartão fica onde estava, e só o que é novo procura lugar. Arrumar tudo de novo é um pedido
 * de quem usa (voltar ao mapa calculado), nunca efeito de ligar dois itens. Funções puras, como em `world-map.ts`.
 */

const NOWHERE = 'Sem caminho até aqui';
const keyOf = (item: { kind: string; id: string }): string => `${item.kind}:${item.id}`;

interface Spot {
  x: number;
  y: number;
}

/**
 * O mapa `auto`, recém-calculado, com os cartões nos lugares de `before`. Devolve o próprio `auto` quando nada está fora do
 * lugar calculado.
 */
export function settled(auto: WorldMap, before: WorldMap | undefined): WorldMap {
  if (before === undefined || before.cards.length === 0) {
    return auto;
  }
  const origins = originsOf(auto, before);
  const spots = new Map<string, Spot>();
  for (const [key, origin] of origins) {
    spots.set(key, { x: origin.x, y: origin.y });
  }
  const lost = new Set(
    auto.cards.filter((c) => auto.islandsTop !== null && c.y >= auto.islandsTop).map(keyOf),
  );
  for (const card of auto.cards) {
    if (!spots.has(keyOf(card))) {
      spots.set(keyOf(card), placeFor(card, auto, spots, lost));
    }
  }
  const placed = auto.cards.map((card) => ({ ...card, ...(spots.get(keyOf(card)) ?? card) }));
  if (placed.every((card, i) => card.x === auto.cards[i]?.x && card.y === auto.cards[i].y)) {
    return auto;
  }
  const islandsTop = bandOf(placed, lost);
  const cards = placed.map((card) =>
    islandsTop === null && lost.has(keyOf(card)) ? { ...card, note: NOWHERE } : card,
  );
  return { cards, islandsTop, ...linesOf(auto, before, cards, origins) };
}

/** De que cartão de antes veio cada um: o de mesmo id ou, se o id mudou com o nome, o que estava na mesma posição da lista. */
function originsOf(auto: WorldMap, before: WorldMap): Map<string, MapCard> {
  const old = new Map(before.cards.map((c) => [keyOf(c), c]));
  const alive = new Set(auto.cards.map(keyOf));
  const gone = before.cards.filter((c) => !alive.has(keyOf(c)));
  return new Map(
    auto.cards.flatMap((card): [string, MapCard][] => {
      const origin =
        old.get(keyOf(card)) ??
        gone.find((c) => c.kind === card.kind && c.position === card.position);
      return origin ? [[keyOf(card), origin]] : [];
    }),
  );
}

/** Um lugar livre para um cartão novo: perto de um a que se liga; sem nenhum, embaixo (ou na faixa do que não se alcança). */
function placeFor(
  card: MapCard,
  auto: WorldMap,
  spots: ReadonlyMap<string, Spot>,
  lost: ReadonlySet<string>,
): Spot {
  const taken = [...spots.values()];
  const free = (s: Spot): boolean =>
    s.x >= GAP.edge &&
    s.y >= GAP.edge &&
    taken.every(
      (t) =>
        Math.abs(t.x - s.x) >= CARD.width + GAP.edge || Math.abs(t.y - s.y) >= CARD.height + GAP.y,
    );
  const near = auto.lines
    .flatMap(({ from, to }) => (from === keyOf(card) ? [to] : to === keyOf(card) ? [from] : []))
    .flatMap((key) => spots.get(key) ?? [])[0];
  if (near !== undefined) {
    const found = AROUND.map(([c, r]) => ({ x: near.x + c * STEP.x, y: near.y + r * STEP.y })).find(
      free,
    );
    if (found) {
      return found;
    }
  }
  const bottom = Math.max(0, ...taken.map((t) => t.y + CARD.height));
  if (!lost.has(keyOf(card))) {
    return { x: GAP.edge, y: bottom + GAP.y };
  }
  const band = [...lost].flatMap((key) => spots.get(key) ?? []);
  const top = band.length > 0 ? Math.min(...band.map((s) => s.y)) : bottom + BAND;
  const across = Math.max(3, ...taken.map((t) => (t.x - GAP.edge) / STEP.x + 1));
  for (let i = 0; ; i++) {
    const spot = {
      x: GAP.edge + (i % Math.floor(across)) * STEP.x,
      y: top + Math.floor(i / Math.floor(across)) * STEP.y,
    };
    if (free(spot)) {
      return spot; // sempre há: as linhas de baixo estão vazias
    }
  }
}

/** Os lugares em volta de um cartão, em colunas e linhas, do melhor ao pior: logo à direita, e depois cada vez mais longe. */
const AROUND = [-3, -2, -1, 0, 1, 2, 3, 4]
  .flatMap((c) => [0, 1, -1, 2, -2, 3, -3, 4, -4].map((r): [number, number] => [c, r]))
  .sort(([a, b], [c, d]) => (a - 1) ** 2 + b ** 2 - ((c - 1) ** 2 + d ** 2));

/** Onde fica o título da faixa do que não se alcança, ou `null` se ela já se misturou com o resto. */
function bandOf(cards: readonly MapCard[], lost: ReadonlySet<string>): number | null {
  if (lost.size === 0) {
    return null;
  }
  const top = Math.min(...cards.filter((c) => lost.has(keyOf(c))).map((c) => c.y));
  const others = cards.filter((c) => !lost.has(keyOf(c)));
  return others.every((c) => c.y + CARD.height <= top - BAND + GAP.y) ? top : null;
}

/** As linhas: a de antes, se nada entrou no caminho dela; senão, uma nova que contorne os cartões. */
function linesOf(
  auto: WorldMap,
  before: WorldMap,
  cards: readonly MapCard[],
  origins: ReadonlyMap<string, MapCard>,
): Pick<WorldMap, 'lines' | 'width' | 'height'> {
  const at = new Map(cards.map((c) => [keyOf(c), c]));
  const nameOf = (key: string): string => {
    const origin = origins.get(key);
    return origin ? keyOf(origin) : '';
  };
  let width = Math.max(...cards.map((c) => c.x + CARD.width + GAP.edge));
  let height = Math.max(...cards.map((c) => c.y + CARD.height + GAP.edge));
  const lines = auto.lines.flatMap((line) => {
    const [from, to] = [at.get(line.from), at.get(line.to)];
    if (!from || !to) {
      return [];
    }
    const old = before.lines.find(
      (l) => l.from === nameOf(line.from) && l.to === nameOf(line.to) && l.style === line.style,
    );
    const drawn = route(from, to, cards, old);
    width = Math.max(width, drawn.right + GAP.edge / 2);
    height = Math.max(height, drawn.bottom + GAP.edge / 2);
    return [{ ...line, d: drawn.d, arrow: line.style === 'oneway' ? drawn.arrow : null }];
  });
  return { lines, width, height };
}
