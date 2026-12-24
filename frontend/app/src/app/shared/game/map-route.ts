import { CARD, type MapArrow, type MapLine } from './world-map';

/**
 * Por onde passa a linha entre dois cartões em lugares quaisquer: sai de um dos quatro lados de um, chega a um dos quatro do
 * outro e curva o bastante para não passar por trás de nenhum cartão, se houver como.
 */

interface Spot {
  x: number;
  y: number;
}

/** Os quatro lados de um cartão: para onde cada um olha, e como fica a seta que chega nele. */
export const SIDES: readonly { x: number; y: number; turn: MapArrow['turn'] }[] = [
  { x: 1, y: 0, turn: 'left' },
  { x: -1, y: 0, turn: 'right' },
  { x: 0, y: -1, turn: 'down' },
  { x: 0, y: 1, turn: 'up' },
];

/** O meio de um lado de um cartão: de onde saem as linhas, e onde se puxa uma nova. */
export function edgeOf(card: Spot, side: { x: number; y: number }): Spot {
  return {
    x: card.x + (CARD.width * (1 + side.x)) / 2,
    y: card.y + (CARD.height * (1 + side.y)) / 2,
  };
}

/** Uma linha pronta, e até onde ela vai para a direita e para baixo. */
interface Drawn {
  d: string;
  arrow: MapArrow | null;
  right: number;
  bottom: number;
}

/** Quanto a curva se afasta do cartão antes de virar (`rem`): rente, para caber entre duas fileiras, ou folgada. */
const REACHES = [1.6, 4, 8];
/** Quanto um cartão no caminho pesa contra o comprimento da linha: contornar vale quase sempre. */
const BLOCKED = 200;
const SAMPLES = 16;
/** A folga por dentro da borda de um cartão que ainda não conta como passar por trás dele. */
const SLACK = 0.2;

/** A linha de `a` a `b`, com `cards` no caminho. `old` é a de antes: fica, se ninguém entrou na frente dela. */
export function route(
  a: Spot,
  b: Spot,
  cards: readonly Spot[],
  old?: Pick<MapLine, 'd' | 'arrow'>,
): Drawn {
  if (old !== undefined) {
    const points = pointsOf(old.d);
    if (blocked(points, cards) === 0) {
      return { d: old.d, arrow: old.arrow, ...extent(points) };
    }
  }
  let best: Drawn | null = null;
  let least = Infinity;
  for (const from of SIDES) {
    for (const to of SIDES) {
      const [start, end] = [edgeOf(a, from), edgeOf(b, to)];
      const away = Math.abs((end.x - start.x) * from.x + (end.y - start.y) * from.y) / 2;
      for (const reach of from.x === -to.x && from.y === -to.y ? [away, ...REACHES] : REACHES) {
        const d =
          `M${start.x} ${start.y}C${start.x + from.x * reach} ${start.y + from.y * reach} ` +
          `${end.x + to.x * reach} ${end.y + to.y * reach} ${end.x} ${end.y}`;
        const points = pointsOf(d);
        const cost = lengthOf(points) + blocked(points, cards) * BLOCKED;
        if (cost < least - 0.01) {
          least = cost;
          best = { d, arrow: { ...end, turn: to.turn }, ...extent(points) };
        }
      }
    }
  }
  return best ?? { d: '', arrow: null, right: 0, bottom: 0 };
}

/** Pontos ao longo de um traço feito de `M`, `C` e `L`. */
function pointsOf(d: string): Spot[] {
  const points: Spot[] = [];
  let last: Spot = { x: 0, y: 0 };
  for (const [, command, text = ''] of d.matchAll(/([MCL])([^MCL]*)/g)) {
    const n = text.trim().split(/\s+/).map(Number);
    const at = (i: number): Spot => ({ x: n[i * 2] ?? 0, y: n[i * 2 + 1] ?? 0 });
    const curve = command === 'C' ? [last, at(0), at(1), at(2)] : [last, last, at(0), at(0)];
    const end = curve[3] ?? last;
    if (command === 'M') {
      points.push(end);
    } else {
      for (let i = 1; i <= SAMPLES; i++) {
        points.push(bezier(curve, i / SAMPLES));
      }
    }
    last = end;
  }
  return points;
}

function bezier(curve: readonly Spot[], t: number): Spot {
  const weights = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
  const sum = (axis: 'x' | 'y'): number =>
    curve.reduce((total, p, i) => total + p[axis] * (weights[i] ?? 0), 0);
  return { x: sum('x'), y: sum('y') };
}

/** Quantos cartões a linha atravessa, contando os das pontas; sair do quadro por cima ou pela esquerda conta como um. */
function blocked(points: readonly Spot[], cards: readonly Spot[]): number {
  const hits = cards.filter((c) =>
    points.some(
      (p) =>
        p.x > c.x + SLACK &&
        p.x < c.x + CARD.width - SLACK &&
        p.y > c.y + SLACK &&
        p.y < c.y + CARD.height - SLACK,
    ),
  ).length;
  return hits + (points.some((p) => p.x < 0.1 || p.y < 0.1) ? 1 : 0);
}

function lengthOf(points: readonly Spot[]): number {
  return points
    .slice(1)
    .reduce(
      (sum, p, i) => sum + Math.hypot(p.x - (points[i]?.x ?? 0), p.y - (points[i]?.y ?? 0)),
      0,
    );
}

function extent(points: readonly Spot[]): { right: number; bottom: number } {
  return {
    right: Math.max(...points.map((p) => p.x)),
    bottom: Math.max(...points.map((p) => p.y)),
  };
}
