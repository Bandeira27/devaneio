import type { Campaign } from '@contract/api_responses';
import { beat, emptyCampaign, location } from './campaign-edit';
import { settled } from './map-places';
import { SIDES, edgeOf, route } from './map-route';
import { CARD, placesMap, plotMap, type WorldMap } from './world-map';

/** Uma campanha com os caminhos dados (ida e volta); o primeiro local é o começo. */
function places(ids: string[], ways: [string, string][]): Campaign {
  const locations = ids.map((id) => ({
    ...location(id, id),
    connections: ways.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : [])),
  }));
  return { ...emptyCampaign('c', 'C'), locations, start_location_id: ids[0] ?? '' };
}
const spots = (map: WorldMap) => Object.fromEntries(map.cards.map((c) => [c.id, [c.x, c.y]]));
const overlaps = (map: WorldMap) =>
  map.cards.flatMap((a, i) =>
    map.cards
      .slice(i + 1)
      .filter((b) => Math.abs(a.x - b.x) < CARD.width && Math.abs(a.y - b.y) < CARD.height),
  );

describe('o mapa depois de editar', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const ways: [string, string][] = [
    ['a', 'b'],
    ['a', 'c'],
    ['b', 'd'],
  ];
  const first = placesMap(places(ids, ways));

  it('ligar dois itens não tira nenhum cartão do lugar; só entra a linha', () => {
    const auto = placesMap(places(ids, [...ways, ['a', 'e'], ['a', 'd']]));
    expect(spots(auto)).not.toEqual(spots(first)); // a arrumação calculada mudaria
    const map = settled(auto, first);
    expect(spots(map)).toEqual(spots(first));
    expect(map.lines).toHaveLength(5);
    for (const line of first.lines) {
      expect(map.lines).toContainEqual(line); // as que já existiam ficam iguais
    }
  });

  it('sem nada fora do lugar, é o próprio mapa calculado', () => {
    const auto = placesMap(places(ids, ways));
    expect(settled(auto, first)).toBe(auto);
    expect(settled(auto, undefined)).toBe(auto);
  });

  it('mudar o nome (e o id com ele) não tira o cartão do lugar', () => {
    const linked = settled(placesMap(places(ids, [...ways, ['a', 'e']])), first);
    const renamed = placesMap(places(['a', 'b', 'c', 'd', 'x'], [...ways, ['a', 'x']]));
    expect(spots(settled(renamed, linked))['x']).toEqual(spots(first)['e']);
  });

  it('um local novo entra perto de quem o liga, sem cobrir ninguém', () => {
    let map = settled(placesMap(places(ids, [...ways, ['a', 'e']])), first);
    const kept = spots(map);
    const more = [...ids];
    const links = [...ways, ['a', 'e'] as [string, string]];
    for (let i = 0; i < 25; i++) {
      more.push(`n${i}`);
      if (i % 3 > 0) {
        links.push(['b', `n${i}`]);
      }
      map = settled(placesMap(places(more, links)), map);
      expect(overlaps(map)).toEqual([]);
    }
    expect(spots(map)).toMatchObject(kept);
    for (const card of map.cards) {
      expect(card.x + CARD.width).toBeLessThanOrEqual(map.width);
      expect(card.y + CARD.height).toBeLessThanOrEqual(map.height);
    }
  });

  it('o título da faixa some quando ela se mistura, e quem segue sem caminho diz isso no cartão', () => {
    const before = placesMap(places([...ids, 'f'], ways));
    const map = settled(placesMap(places([...ids, 'f'], [...ways, ['a', 'e']])), before);
    expect(map.islandsTop).toBeNull();
    expect(map.cards.find((c) => c.id === 'f')?.note).toBe('Sem caminho até aqui');
    expect(map.cards.find((c) => c.id === 'e')?.note).toBe('');
  });

  it('remover um item deixa os outros onde estão', () => {
    const linked = settled(placesMap(places(ids, [...ways, ['a', 'e']])), first);
    const map = settled(
      placesMap(
        places(
          ['a', 'b', 'd', 'e'],
          [
            ['a', 'b'],
            ['b', 'd'],
            ['a', 'e'],
          ],
        ),
      ),
      linked,
    );
    expect(Object.keys(spots(map))).toEqual(['a', 'b', 'd', 'e']);
    expect(spots(first)).toMatchObject(spots(map));
  });

  it('vale para a trama: pôr um marco depois de outro não o muda de coluna', () => {
    const plot = (requires: string[]) =>
      plotMap({
        ...emptyCampaign('c', 'C'),
        beats: [beat('a', 'a'), beat('b', 'b'), { ...beat('c', 'c'), requires }],
      });
    const before = plot([]);
    expect(spots(settled(plot(['a', 'b']), before))).toEqual(spots(before));
  });
});

describe('a linha entre dois cartões', () => {
  const at = (x: number, y: number) => ({ x, y });
  const behind = (d: string, card: { x: number; y: number }) => {
    const [mx = 0, my = 0, ...c] = [...d.matchAll(/-?[\d.]+/g)].map((m) => Number(m[0]));
    const points = [mx, my, ...c];
    return Array.from({ length: 41 }, (_, i) => i / 40).some((t) => {
      const w = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
      const [x, y] = [0, 1].map((axis) =>
        w.reduce((sum, weight, i) => sum + weight * (points[i * 2 + axis] ?? 0), 0),
      ) as [number, number];
      return (
        x > card.x + 0.4 &&
        x < card.x + CARD.width - 0.4 &&
        y > card.y + 0.4 &&
        y < card.y + CARD.height - 0.4
      );
    });
  };

  it('contorna o cartão que está no meio, na mesma fileira ou na mesma coluna', () => {
    for (const [a, middle, b] of [
      [at(1.5, 8), at(18.5, 8), at(35.5, 8)],
      [at(20, 1.5), at(20, 8.25), at(20, 15)],
    ] as const) {
      const { d } = route(a, b, [a, middle, b]);
      expect([a, middle, b].map((card) => behind(d, card))).toEqual([false, false, false]);
    }
  });

  it('sai pelo lado que olha para o outro', () => {
    const [a, right, below] = [at(20, 8), at(40, 8), at(20, 30)];
    const start = (d: string) => /^M(\S+) (\S+)C/.exec(d)?.slice(1).map(Number);
    const side = (x: number, y: number) => Object.values(edgeOf(a, { x, y }));
    expect(start(route(a, right, [a, right]).d)).toEqual(side(1, 0));
    expect(start(route(right, a, [a, right]).d)).toEqual(
      Object.values(edgeOf(right, { x: -1, y: 0 })),
    );
    expect(start(route(a, below, [a, below]).d)).toEqual(side(0, 1));
    expect(SIDES).toHaveLength(4);
  });

  it('fica a de antes, a não ser que alguém tenha entrado na frente dela', () => {
    const [a, b] = [at(1.5, 8), at(35.5, 8)];
    const old = route(a, b, [a, b]);
    expect(route(a, b, [a, b, at(18.5, 20)], old).d).toBe(old.d);
    expect(route(a, b, [a, b, at(18.5, 8)], old).d).not.toBe(old.d);
  });
});
