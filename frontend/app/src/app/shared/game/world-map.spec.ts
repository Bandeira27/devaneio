import type { Campaign } from '@contract/api_responses';
import { beat, emptyCampaign, fact, location, npc } from './campaign-edit';
import { CARD, placesMap, plotMap, type WorldMap } from './world-map';

const base = emptyCampaign('c', 'C');

/** Uma campanha com os locais e caminhos dados; o primeiro é o começo. */
function places(ways: Record<string, string[]>, npcs: Campaign['npcs'] = []): Campaign {
  const locations = Object.entries(ways).map(([id, connections]) => ({
    ...location(id, id.toUpperCase()),
    connections,
  }));
  return { ...base, locations, start_location_id: locations[0]?.id ?? '', npcs };
}

/** Uma campanha sorteada (sempre a mesma), com caminhos de ida e volta entre vizinhos. */
function crowd(count: number): Campaign {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const ways = new Map(Array.from({ length: count }, (_, i) => [i, new Set<number>()]));
  const join = (a: number, b: number) => {
    if (a !== b) {
      ways.get(a)?.add(b);
      ways.get(b)?.add(a);
    }
  };
  for (let i = 1; i < count; i++) {
    join(i, Math.max(0, i - 1 - Math.floor(random() * 6)));
  }
  for (let k = 0; k < count * 0.3; k++) {
    const a = Math.floor(random() * count);
    join(a, Math.min(count - 1, a + 1 + Math.floor(random() * 5)));
  }
  return places(
    Object.fromEntries([...ways].map(([i, set]) => [`l${i}`, [...set].map((j) => `l${j}`)])),
  );
}

const at = (map: WorldMap, id: string) => {
  const card = map.cards.find((c) => c.id === id);
  if (card === undefined) {
    throw new Error(`sem o cartão ${id}`);
  }
  return card;
};
const bare = (key: string): string => key.slice(key.indexOf(':') + 1);
const overlaps = (map: WorldMap): string[] =>
  map.cards.flatMap((a, i) =>
    map.cards
      .slice(i + 1)
      .filter((b) => Math.abs(a.x - b.x) < CARD.width && Math.abs(a.y - b.y) < CARD.height)
      .map((b) => `${a.id} e ${b.id}`),
  );

describe('mapa dos locais', () => {
  it('a coluna é a distância até o começo, e cada caminho é uma linha só', () => {
    const map = placesMap(
      places({ vila: ['ponte'], ponte: ['vila', 'cripta'], cripta: ['ponte'] }),
    );
    expect([at(map, 'vila').x, at(map, 'ponte').x, at(map, 'cripta').x]).toEqual(
      [...map.cards.map((c) => c.x)].sort((a, b) => a - b),
    );
    expect(map.lines.map((l) => [l.from, l.to, l.style])).toEqual([
      ['location:vila', 'location:ponte', 'way'],
      ['location:ponte', 'location:cripta', 'way'],
    ]);
    expect(map.lines.every((l) => l.arrow === null)).toBe(true);
  });

  it('um caminho só de ida ganha seta para onde leva', () => {
    const map = placesMap(places({ vila: ['poco'], poco: [] }));
    expect(map.lines[0]).toMatchObject({
      from: 'location:vila',
      to: 'location:poco',
      style: 'oneway',
    });
    expect(map.lines[0]?.arrow).toMatchObject({ x: at(map, 'poco').x, turn: 'right' });
  });

  it('mostra dois NPCs e quantos faltam, e diz a que cada local se liga', () => {
    const npcs = ['Ana', 'Bento', 'Cora', 'Davi', 'Elza'].map((name) => ({
      ...npc(name, name),
      location_id: 'vila',
    }));
    const map = placesMap(places({ vila: ['ponte'], ponte: ['vila'] }, npcs));
    expect(at(map, 'vila')).toMatchObject({
      label: 'VILA',
      note: 'Ana, Bento e mais 3',
      links: ['PONTE'],
      position: 0,
    });
    expect(at(map, 'ponte').note).toBe('');
  });

  it('o que não se alcança fica numa faixa embaixo, sem sumir', () => {
    const map = placesMap(
      places({ vila: ['ponte'], ponte: ['vila'], ilha: ['farol'], farol: ['ilha'], so: [] }),
    );
    const top = map.islandsTop ?? 0;
    expect(top).toBeGreaterThan(at(map, 'ponte').y + CARD.height);
    for (const id of ['ilha', 'farol', 'so']) {
      expect(at(map, id).y).toBeGreaterThanOrEqual(top);
    }
    expect(map.lines).toHaveLength(2);
    expect(overlaps(map)).toEqual([]);
    expect(placesMap(places({ vila: [] })).islandsTop).toBeNull();
  });

  it('a curva por fora da última coluna cabe no mapa', () => {
    const map = placesMap(places({ v: ['a', 'b', 'c'], a: ['v', 'c'], b: ['v'], c: ['v', 'a'] }));
    const outside = map.lines.find((l) => bare(l.from) === 'a' && bare(l.to) === 'c');
    const [x = 0, out = 0] = [...(outside?.d ?? '').matchAll(/[MC](\S+)/g)].map((m) =>
      Number(m[1]),
    );
    expect(x + (out - x) * 0.75).toBeLessThan(map.width);
  });

  it('muitos locais soltos se arrumam em linhas, e não numa pilha', () => {
    const loose = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`s${i}`, []]));
    const map = placesMap(places({ vila: [], ...loose }));
    expect(new Set(map.cards.map((c) => c.x)).size).toBeGreaterThan(2);
    expect(overlaps(map)).toEqual([]);
  });

  it.each([1, 5, 12, 30, 60])('com %i locais, nenhum cartão fica sobre outro nem fora', (count) => {
    const map = placesMap(crowd(count));
    expect(map.cards).toHaveLength(count);
    expect(overlaps(map)).toEqual([]);
    for (const card of map.cards) {
      expect(card.x).toBeGreaterThanOrEqual(0);
      expect(card.x + CARD.width).toBeLessThanOrEqual(map.width);
      expect(card.y + CARD.height).toBeLessThanOrEqual(map.height);
    }
  });

  it('com 60 locais as linhas pouco se cruzam, e a mesma campanha dá sempre o mesmo mapa', () => {
    const map = placesMap(crowd(60));
    const between = map.lines
      .map((l) => ({ a: at(map, bare(l.from)), b: at(map, bare(l.to)) }))
      .map(({ a, b }) => (a.x < b.x ? { a, b } : { a: b, b: a }));
    const crossings = between.flatMap((p, i) =>
      between
        .slice(i + 1)
        .filter((q) => p.a.x === q.a.x && p.b.x === q.b.x && p.a.x !== p.b.x)
        .filter((q) => (p.a.y - q.a.y) * (p.b.y - q.b.y) < 0),
    );
    expect(crossings.length).toBeLessThan(10);
    expect(placesMap(crowd(60))).toEqual(map);
  });

  it('sem nenhum local, o mapa é vazio; um começo que não existe usa o primeiro', () => {
    expect(placesMap({ ...base, locations: [] })).toMatchObject({ cards: [], lines: [] });
    const lost = { ...places({ vila: ['ponte'], ponte: ['vila'] }), start_location_id: 'nada' };
    expect(at(placesMap(lost), 'vila').x).toBeLessThan(at(placesMap(lost), 'ponte').x);
  });

  it('um caminho para um local que não existe não quebra o mapa', () => {
    expect(placesMap(places({ vila: ['sumiu'] })).lines).toEqual([]);
  });
});

describe('mapa da trama', () => {
  const plot = (beats: Record<string, string[]>, facts: Campaign['facts'] = []): Campaign => ({
    ...base,
    beats: Object.entries(beats).map(([id, requires]) => ({ ...beat(id, id), requires })),
    facts,
  });

  it('um marco fica depois de todos os que exige', () => {
    const map = plotMap(plot({ a: [], b: ['a'], c: ['a', 'b'] }));
    expect(at(map, 'a').x).toBeLessThan(at(map, 'b').x);
    expect(at(map, 'b').x).toBeLessThan(at(map, 'c').x);
    expect(map.lines.map((l) => `${bare(l.from)}>${bare(l.to)} ${l.style}`)).toEqual([
      'a>b order',
      'a>c order',
      'b>c order',
    ]);
    expect(overlaps(map)).toEqual([]);
  });

  it('uma linha que pula uma coluna passa entre os cartões, e não por trás deles', () => {
    const map = plotMap(plot({ a: [], b: ['a'], c: ['a', 'b'] }));
    const line = map.lines.find((l) => bare(l.from) === 'a' && bare(l.to) === 'c');
    const b = at(map, 'b');
    /** A altura em que a linha atravessa a coluna do meio: a do trecho reto. */
    const level = Number(/L\S+ (\S+?)C/.exec(line?.d ?? '')?.[1]);
    expect(level < b.y || level > b.y + CARD.height).toBe(true);
    expect(level).toBeLessThan(map.height);
  });

  it('exigir o mesmo marco duas vezes é uma linha só', () => {
    const map = plotMap(plot({ a: [], b: ['a', 'a'] }));
    expect(map.lines).toHaveLength(1);
    expect(at(map, 'b').links).toEqual(['a']);
  });

  it('entram só os fatos que um marco revela, mesmo dentro de grupos', () => {
    const hidden = { ...fact('f', 'O altar'), reveal_when: [] };
    const shown: Campaign['facts'][number] = {
      ...fact('g', 'A chave'),
      reveal_when: [
        {
          kind: 'any',
          of: [
            { kind: 'turn_at_least', turn: 3 },
            { kind: 'beat_done', beat_id: 'b' },
          ],
        },
      ],
    };
    const map = plotMap(plot({ a: [], b: ['a'] }, [hidden, shown]));
    expect(map.cards.map((c) => [c.kind, c.id])).toEqual([
      ['beat', 'a'],
      ['beat', 'b'],
      ['fact', 'g'],
    ]);
    expect(map.lines.at(-1)).toMatchObject({ from: 'beat:b', to: 'fact:g', style: 'reveals' });
    expect(at(map, 'g').x).toBeGreaterThan(at(map, 'b').x);
  });

  it('um marco que não vale ("não concluído") não revela', () => {
    const when: Campaign['facts'][number]['reveal_when'] = [
      { kind: 'not', condition: { kind: 'beat_done', beat_id: 'a' } },
    ];
    const map = plotMap(plot({ a: [] }, [{ ...fact('f', 'F'), reveal_when: when }]));
    expect(map.cards.map((c) => c.id)).toEqual(['a']);
  });

  it('uma roda de marcos vinda do arquivo aparece, sem travar', () => {
    const map = plotMap(plot({ a: ['c'], b: ['a'], c: ['b'], d: ['d'] }));
    expect(map.cards).toHaveLength(4);
    expect(Math.min(...map.cards.map((c) => c.x))).toBeLessThan(2); // sem coluna vazia no começo
    expect(overlaps(map)).toEqual([]);
  });

  it('um marco e um fato com o mesmo id são cartões diferentes', () => {
    const same: Campaign['facts'][number] = {
      ...fact('a', 'Fato'),
      reveal_when: [{ kind: 'beat_done', beat_id: 'a' }],
    };
    const map = plotMap(plot({ a: [] }, [same]));
    expect(map.cards).toHaveLength(2);
    expect(map.lines).toHaveLength(1);
    expect(map.cards[0]?.x).toBeLessThan(map.cards[1]?.x ?? 0);
  });
});
