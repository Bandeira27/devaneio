import type { Campaign } from '@contract/api_responses';
import { beat, emptyCampaign, faction, fact, location, npc } from './campaign-edit';
import {
  factSubject,
  linkable,
  linkItems,
  linksOf,
  unlinkItems,
  type ItemRef,
  canLink,
} from './links';

/** Vila e ponte ligadas nos dois sentidos; da ponte se cai na gruta, que não tem volta. */
function world(over: Partial<Campaign> = {}): Campaign {
  return {
    ...emptyCampaign('c', 'C'),
    locations: [
      { ...location('vila', 'Vila'), connections: ['ponte'] },
      { ...location('ponte', 'Ponte'), connections: ['vila', 'gruta'] },
      location('gruta', 'Gruta'),
    ],
    factions: [faction('culto', 'Culto')],
    npcs: [
      { ...npc('bram', 'Bram'), location_id: 'vila', faction_id: 'culto' },
      { ...npc('vael', 'Vael'), location_id: 'ponte' },
    ],
    beats: [
      beat('chegada', 'A chegada'),
      {
        ...beat('queda', 'A queda'),
        requires: ['chegada'],
        activate_when: [{ kind: 'at_location', location_id: 'gruta' }],
      },
    ],
    facts: [
      { ...fact('lider', 'Bram lidera.'), about: 'bram' },
      {
        ...fact('tunel', 'Há um túnel.'),
        reveal_when: [
          {
            kind: 'any',
            of: [
              { kind: 'npc_down', npc_id: 'bram' },
              { kind: 'beat_done', beat_id: 'chegada' },
            ],
          },
        ],
      },
    ],
    ...over,
  } as Campaign;
}

/** Os grupos em texto: `Título: item, item`. */
function shown(campaign: Campaign, ref: ItemRef): string[] {
  return linksOf(campaign, ref).map(
    (g) => `${g.title}: ${g.items.map((i) => i.label).join(', ') || '-'}`,
  );
}

describe('linksOf: o que se liga a um item', () => {
  it('de um local: quem está nele, para onde se vai e de onde só se chega', () => {
    expect(shown(world(), { kind: 'location', id: 'ponte' })).toEqual([
      'NPCs aqui: Vael',
      'Caminhos: Vila, Gruta',
      'Fatos sobre isto: -',
    ]);
    expect(shown(world(), { kind: 'location', id: 'gruta' })).toEqual([
      'NPCs aqui: -',
      'Caminhos: -',
      'Chega-se de: Ponte',
      'Fatos sobre isto: -',
      'Citado em: A queda',
    ]);
  });

  it('de um NPC: onde está, a facção, os fatos dele e quem o cita, mesmo dentro de um grupo', () => {
    expect(shown(world(), { kind: 'npc', id: 'bram' })).toEqual([
      'Onde está: Vila',
      'Facção: Culto',
      'Fatos sobre isto: Bram lidera.',
      'Citado em: Há um túnel.',
    ]);
  });

  it('de um marco: o que vem antes, o que ele abre e quem o cita', () => {
    expect(shown(world(), { kind: 'beat', id: 'chegada' })).toEqual([
      'Vem depois de: -',
      'Abre caminho para: A queda',
      'Fatos sobre isto: -',
      'Citado em: Há um túnel.',
    ]);
  });

  it('de uma facção, os membros; de um fato, o assunto; de uma página da crônica, nada', () => {
    const campaign = world({ lore: [{ id: 'origem', title: 'Origem', text: '' }] });
    expect(shown(campaign, { kind: 'faction', id: 'culto' })).toEqual([
      'Membros: Bram',
      'Fatos sobre isto: -',
    ]);
    expect(shown(campaign, { kind: 'fact', id: 'lider' })).toEqual(['Sobre: Bram']);
    expect(shown(campaign, { kind: 'lore', id: 'origem' })).toEqual([]);
  });

  it('acha o item citado numa regra, numa ação e na conversa de um NPC', () => {
    const campaign = world({
      rules: [
        {
          id: 'r',
          name: 'Medo',
          description: '',
          on: { event: 'move', to_location_id: 'gruta', from_location_id: null },
          when: [],
          do: [{ effect: 'reveal_fact', fact_id: 'tunel' }],
          otherwise: [],
          cycle_ack: null,
        },
      ],
      actions: [
        {
          id: 'a',
          name: 'Descer',
          description: '',
          role: 'action',
          llm: false,
          param: null,
          steps: [{ effect: 'move', to_location_id: 'gruta' }],
        },
      ],
    });
    const talking: Campaign = {
      ...campaign,
      npcs: campaign.npcs.map((n) =>
        n.id === 'vael'
          ? {
              ...n,
              talk: {
                mode: 'lines',
                voice: '',
                topics: [
                  {
                    id: 't',
                    label: 'A gruta',
                    text: '',
                    text_fail: '',
                    when: [{ kind: 'at_location', location_id: 'gruta' }],
                    once: false,
                    parley: false,
                    costs_action: false,
                    check: null,
                  },
                ],
              },
            }
          : n,
      ),
    };
    expect(shown(talking, { kind: 'location', id: 'gruta' }).at(-1)).toBe(
      'Citado em: Vael, A queda, Medo, Descer',
    );
  });

  it('cada item diz o tipo e a posição, para a tela levar até ele', () => {
    const [here] = linksOf(world(), { kind: 'location', id: 'ponte' });
    expect(here?.items).toEqual([{ kind: 'npc', id: 'vael', position: 1, label: 'Vael' }]);
  });

  it('item sem nome aparece pelo id', () => {
    const campaign = world({ npcs: [{ ...npc('x', ''), location_id: 'vila' }] });
    expect(shown(campaign, { kind: 'location', id: 'vila' })[0]).toBe('NPCs aqui: x');
  });
});

describe('factSubject', () => {
  it('com ids iguais em tipos diferentes, o assunto é um só: o fato não aparece nos dois', () => {
    const campaign = world({
      npcs: [npc('vila', 'Vila, a guarda')],
      facts: [{ ...fact('f', 'Algo.'), about: 'vila' }],
    });
    expect(factSubject(campaign, 'vila')?.kind).toBe('location');
    // Ligar um fato a este NPC o ligaria ao local: a tela não oferece o que não aconteceria.
    expect(shown(campaign, { kind: 'npc', id: 'vila' })).toEqual([]);
  });

  it('assunto que não existe mais é nenhum', () => {
    expect(factSubject(world(), 'ninguem')).toBeNull();
    expect(factSubject(world(), null)).toBeNull();
  });
});

describe('linkable: o que ainda dá para ligar', () => {
  const offered = (campaign: Campaign, ref: ItemRef, group: string): string[] => {
    const found = linksOf(campaign, ref).find((g) => g.id === group);
    return found ? linkable(campaign, ref, found).map((e) => e.id) : [];
  };

  it('fora o próprio item e os que já estão ligados', () => {
    expect(offered(world(), { kind: 'location', id: 'vila' }, 'ways')).toEqual(['gruta']);
    expect(offered(world(), { kind: 'location', id: 'vila' }, 'here')).toEqual(['vael']);
  });

  it('dos fatos, só os que ainda não falam de ninguém', () => {
    expect(offered(world(), { kind: 'location', id: 'vila' }, 'about')).toEqual(['tunel']);
  });

  it('dos marcos, nenhum que feche uma roda, nem passando por outros', () => {
    const chain = world({
      beats: [
        beat('a', 'A'),
        { ...beat('b', 'B'), requires: ['a'] },
        { ...beat('c', 'C'), requires: ['b'] },
        beat('solto', 'Solto'),
      ],
    });
    expect(offered(chain, { kind: 'beat', id: 'a' }, 'before')).toEqual(['solto']);
    expect(offered(chain, { kind: 'beat', id: 'c' }, 'after')).toEqual(['solto']);
    expect(offered(chain, { kind: 'beat', id: 'c' }, 'before')).toEqual(['a', 'solto']);
  });

  it('marcos que já estão em roda não travam a conta', () => {
    const loop = world({
      beats: [
        { ...beat('a', 'A'), requires: ['b'] },
        { ...beat('b', 'B'), requires: ['a'] },
      ],
    });
    expect(offered(loop, { kind: 'beat', id: 'a' }, 'before')).toEqual([]);
  });
});

describe('unlinkItems: desfazer uma ligação', () => {
  /** Desliga o primeiro item do grupo e diz como o grupo ficou. */
  const without = (ref: ItemRef, title: string): string[] => {
    const campaign = world();
    const group = linksOf(campaign, ref).find((g) => g.title === title);
    const first = group?.items[0];
    if (!group || !first) {
      throw new Error(`sem ${title}`);
    }
    return shown(unlinkItems(campaign, ref, group.id, first), ref).filter((l) =>
      l.startsWith(title),
    );
  };

  it.each<[string, ItemRef, string[]]>([
    ['NPCs aqui', { kind: 'location', id: 'vila' }, ['NPCs aqui: -']],
    ['Onde está', { kind: 'npc', id: 'bram' }, []],
    ['Membros', { kind: 'faction', id: 'culto' }, ['Membros: -']],
    ['Facção', { kind: 'npc', id: 'bram' }, []],
    ['Chega-se de', { kind: 'location', id: 'gruta' }, []],
    ['Fatos sobre isto', { kind: 'npc', id: 'bram' }, ['Fatos sobre isto: -']],
    ['Sobre', { kind: 'fact', id: 'lider' }, []],
    ['Vem depois de', { kind: 'beat', id: 'queda' }, ['Vem depois de: -']],
    ['Abre caminho para', { kind: 'beat', id: 'chegada' }, ['Abre caminho para: -']],
  ])('%s', (title, ref, after) => {
    expect(without(ref, title)).toEqual(after);
  });

  it('um caminho sai nos dois sentidos, e os outros ficam', () => {
    const after = unlinkItems(world(), { kind: 'location', id: 'vila' }, 'ways', {
      kind: 'location',
      id: 'ponte',
    });
    expect(after.locations.map((l) => l.connections)).toEqual([[], ['gruta'], []]);
  });

  it('quem só cita o item não se desliga por aqui', () => {
    const campaign = world();
    const cited: ItemRef = { kind: 'beat', id: 'queda' };
    expect(unlinkItems(campaign, { kind: 'location', id: 'gruta' }, 'cited', cited)).toBe(campaign);
  });
});

describe('linkItems: ligar dois itens', () => {
  const link = (from: ItemRef, to: ItemRef): Campaign => linkItems(world(), from, to);

  it('um NPC a um local ou a uma facção', () => {
    const gruta = link({ kind: 'location', id: 'gruta' }, { kind: 'npc', id: 'bram' });
    expect(gruta.npcs[0]?.location_id).toBe('gruta');
    const culto = link({ kind: 'faction', id: 'culto' }, { kind: 'npc', id: 'vael' });
    expect(culto.npcs[1]?.faction_id).toBe('culto');
  });

  it('dois locais, nos dois sentidos e sem repetir o caminho que já havia', () => {
    const after = link({ kind: 'location', id: 'gruta' }, { kind: 'location', id: 'ponte' });
    expect(after.locations.map((l) => l.connections)).toEqual([
      ['ponte'],
      ['vila', 'gruta'],
      ['ponte'],
    ]);
  });

  it('um fato ao assunto dele e um marco ao que vem antes', () => {
    const about = link({ kind: 'location', id: 'vila' }, { kind: 'fact', id: 'tunel' });
    expect(about.facts[1]?.about).toBe('vila');
    const twice = linkItems(
      link({ kind: 'beat', id: 'queda' }, { kind: 'beat', id: 'chegada' }),
      { kind: 'beat', id: 'queda' },
      { kind: 'beat', id: 'chegada' },
    );
    expect(twice.beats[0]?.requires).toEqual(['queda']);
  });

  it('um item a ele mesmo, ou um par que não se liga, não muda nada, e a entrada fica intacta', () => {
    const before = world();
    const text = JSON.stringify(before);
    const vila: ItemRef = { kind: 'location', id: 'vila' };
    expect(linkItems(before, vila, vila)).toBe(before);
    expect(linkItems(before, vila, { kind: 'lore', id: 'x' })).toBe(before);
    linkItems(before, vila, { kind: 'npc', id: 'vael' });
    expect(JSON.stringify(before)).toBe(text);
  });
});

describe('canLink: o que se liga no mapa', () => {
  const base = emptyCampaign('c', 'C');
  const at = (id: string, connections: string[]) => ({ ...location(id, id), connections });
  const step = (id: string, requires: string[]) => ({ ...beat(id, id), requires });
  const ref = (kind: ItemRef['kind'], id: string): ItemRef => ({ kind, id });

  it('dois locais sem caminho de ida e volta; um só de ida ainda pode ganhar a volta', () => {
    const campaign = { ...base, locations: [at('a', ['b']), at('b', ['a', 'c']), at('c', [])] };
    const can = (x: string, y: string) => canLink(campaign, ref('location', x), ref('location', y));
    expect([can('a', 'b'), can('b', 'c'), can('c', 'b'), can('a', 'c'), can('a', 'a')]).toEqual([
      false,
      true,
      true,
      true,
      false,
    ]);
  });

  it('dois marcos sem fechar uma roda, nem repetir a ligação', () => {
    const campaign = { ...base, beats: [step('a', []), step('b', ['a']), step('c', ['b'])] };
    const can = (x: string, y: string) => canLink(campaign, ref('beat', x), ref('beat', y));
    expect([can('a', 'b'), can('a', 'c'), can('c', 'a'), can('b', 'a')]).toEqual([
      false,
      true,
      false,
      false,
    ]);
  });

  it('coisas de tipos diferentes não se ligam no mapa', () => {
    expect(canLink(base, ref('location', 'a'), ref('beat', 'a'))).toBe(false);
  });
});
