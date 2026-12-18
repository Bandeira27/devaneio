import type { Campaign, GameState } from '@contract/api_responses';
import { hostCampaign, hostState as state } from '../../testing/fixtures';
import type { BookView } from '@contract/api_responses';
import { bookFilter, groupBookOf, hostBookOf } from './book';

const withFaction: Campaign = {
  ...hostCampaign,
  factions: [
    {
      id: 'culto',
      name: 'O Culto',
      description: 'Devotos de um deus sem nome.',
      goals: ['despertar o deus'],
      private_notes: ['o sacerdote é o líder'],
    },
  ],
  npcs: hostCampaign.npcs.map((n) => (n.id === 'ferreiro' ? { ...n, faction_id: 'culto' } : n)),
};

describe('Livro do anfitrião', () => {
  it('só existe com a campanha inteira e o estado inteiro', () => {
    expect(hostBookOf(null, state())).toBeNull();
    expect(hostBookOf(hostCampaign, null)).toBeNull();
    const view = {
      id: 'c',
      title: 'C',
      premise: 'p',
      location: {},
      npcs: [],
      beats: [],
      facts: [],
    };
    expect(hostBookOf(view as never, state())).toBeNull();
    const player = { ...state() } as Partial<GameState>;
    delete player.rng_seed;
    expect(hostBookOf(hostCampaign, player as never)).toBeNull();
  });

  it('NPCs com hp, local e notas; o NPC sem local diz que não tem', () => {
    const book = hostBookOf(hostCampaign, state());
    expect(book?.npcs[0]).toMatchObject({
      name: 'Bram',
      location: 'Vila',
      hp: { value: 6, max: 8 },
      alive: true,
      here: true,
      hostile: null,
      disposition: 2,
      notes: ['é do culto'],
    });
    expect(book?.npcs[1]).toMatchObject({ location: 'sem local', alive: false, here: false });
  });

  it('hostil segue a regra do motor: vivo, de pé e com disposição abaixo do limiar', () => {
    const base = state();
    const revived = state({
      npcs: {
        ...base.npcs,
        monge: {
          alive: true,
          hp: 5,
          max_hp: 6,
          attributes: {},
          resources: {},
          disposition: -3,
          location_id: null,
        },
      },
    });
    expect(hostBookOf(hostCampaign, revived, 0)?.npcs.map((n) => n.hostile)).toEqual([false, true]);
    expect(hostBookOf(hostCampaign, revived, -3)?.npcs.map((n) => n.hostile)).toEqual([
      false,
      false,
    ]); // o limiar é "abaixo de": igual não é hostil
    // caído (alive false, hp 0) com disposição baixa não é hostil
    expect(hostBookOf(hostCampaign, state(), 0)?.npcs.map((n) => n.hostile)).toEqual([
      false,
      false,
    ]);
  });

  it('sem o limiar, o Livro não diz quem é hostil', () => {
    expect(hostBookOf(hostCampaign, state())?.npcs.map((n) => n.hostile)).toEqual([null, null]);
    expect(hostBookOf(hostCampaign, state(), null)?.npcs.map((n) => n.hostile)).toEqual([
      null,
      null,
    ]);
  });

  it('NPC sem estado na partida conta como de pé, não como caído', () => {
    const sem = state();
    delete (sem.npcs as Record<string, unknown>)['monge'];
    expect(hostBookOf(hostCampaign, sem)?.npcs[1]).toMatchObject({ alive: true, hp: null });
  });

  it('locais com o atual marcado e as notas privadas', () => {
    const book = hostBookOf(hostCampaign, state());
    expect(book?.locations.map((l) => [l.id, l.current])).toEqual([
      ['vila', true],
      ['floresta', false],
    ]);
    expect(book?.locations[0]?.notes).toEqual(['túnel sob a forja']);
  });

  it('facções com metas, notas e o nome de quem pertence a elas', () => {
    const book = hostBookOf(withFaction, state());
    expect(book?.factions).toEqual([
      {
        id: 'culto',
        name: 'O Culto',
        description: 'Devotos de um deus sem nome.',
        goals: ['despertar o deus'],
        members: ['Bram'],
        notes: ['o sacerdote é o líder'],
      },
    ]);
    expect(book?.npcs[0]?.faction).toBe('O Culto');
    expect(book?.npcs[1]?.faction).toBeNull();
  });

  it('campanha sem facções devolve a lista vazia', () => {
    expect(hostBookOf(hostCampaign, state())?.factions).toEqual([]);
  });
});

describe('Livro do grupo', () => {
  const view: BookView = {
    locations: [
      { id: 'vila', name: 'Vila', description: 'Casas.', current: false },
      { id: 'floresta', name: 'Floresta', description: '', current: true },
    ],
    npcs: [
      {
        id: 'ferreiro',
        name: 'Bram',
        description: 'Braços grossos.',
        here: false,
        hostile: false,
        fallen: false,
      },
      { id: 'lobo', name: 'Lobo', description: '', here: true, hostile: true, fallen: false },
      { id: 'rato', name: 'Rato', description: '', here: true, hostile: false, fallen: true },
    ],
    beats: [{ id: 'chegada', title: 'Chegada' }],
    facts: [{ id: 'culto', text: 'Bram é do culto.', about: 'ferreiro' }],
    lore: [{ id: 'queda', title: 'A queda', text: 'O reino caiu.\nEm silêncio.' }],
  };

  it('só tem o que o servidor mandou: sem notas, facções, hp nem disposição', () => {
    const book = groupBookOf(view);
    expect(book.audience).toBe('group');
    expect(book.factions).toBeNull();
    expect(book.npcs[0]).toEqual({
      id: 'ferreiro',
      name: 'Bram',
      description: 'Braços grossos.',
      here: false,
      hostile: null,
      location: null,
      faction: null,
      hp: null,
      alive: null,
      disposition: null,
      notes: [],
    });
    expect(book.locations.map((l) => [l.id, l.current, l.notes])).toEqual([
      ['vila', false, []],
      ['floresta', true, []],
    ]);
  });

  it('quem caiu aqui aparece como caído, e quem está longe não diz nada', () => {
    const [ferreiro, lobo, rato] = groupBookOf(view).npcs;
    expect(ferreiro?.alive).toBeNull();
    expect(lobo?.alive).toBe(true);
    expect(rato?.alive).toBe(false);
  });

  it('hostil só vale para quem está aqui', () => {
    const [ferreiro, lobo] = groupBookOf(view).npcs;
    expect(ferreiro?.hostile).toBeNull();
    expect(lobo?.hostile).toBe(true);
  });

  it('fatos e marcos entram como linhas de texto, na ordem do servidor', () => {
    const book = groupBookOf(view);
    expect(book.facts).toEqual([{ id: 'culto', name: 'Bram é do culto.' }]);
    expect(book.beats).toEqual([{ id: 'chegada', name: 'Chegada' }]);
  });

  it('o do anfitrião não tem fatos nem marcos (estão em Trama)', () => {
    const book = hostBookOf(hostCampaign, state());
    expect(book?.audience).toBe('host');
    expect(book?.facts).toBeNull();
    expect(book?.beats).toBeNull();
  });
});

describe('Crônica do Livro', () => {
  it('o grupo lê as páginas na ordem do servidor, título como nome e texto como descrição', () => {
    const view = {
      locations: [],
      npcs: [],
      beats: [],
      facts: [],
      lore: [
        { id: 'a', title: 'A queda', text: 'O reino caiu.' },
        { id: 'b', title: 'O culto', text: 'Nasceu depois.' },
      ],
    } satisfies BookView;
    expect(groupBookOf(view).lore).toEqual([
      { id: 'a', name: 'A queda', description: 'O reino caiu.' },
      { id: 'b', name: 'O culto', description: 'Nasceu depois.' },
    ]);
  });

  it('o anfitrião lê a mesma crônica da campanha; campanha sem crônica dá lista vazia', () => {
    expect(hostBookOf(hostCampaign, state())?.lore).toEqual([]);
    const told: Campaign = {
      ...hostCampaign,
      lore: [{ id: 'queda', title: 'A queda', text: 'O reino caiu.' }],
    };
    expect(hostBookOf(told, state())?.lore).toEqual([
      { id: 'queda', name: 'A queda', description: 'O reino caiu.' },
    ]);
  });

  it('a busca acha a página pelo texto', () => {
    const pages = [{ name: 'A queda', description: 'O reino caiu.' }];
    expect(bookFilter(pages, 'REINO')).toEqual(pages);
    expect(bookFilter(pages, 'culto')).toEqual([]);
  });
});

describe('busca do Livro', () => {
  const rows = [
    { name: 'Ferreiro Bram', description: 'Braços grossos.', alive: true },
    { name: 'Vael', description: 'Monge calado, perdeu o irmão.', alive: false },
  ];

  it('sem texto nem filtro devolve tudo', () => {
    expect(bookFilter(rows, '')).toEqual(rows);
    expect(bookFilter(rows, '   ')).toEqual(rows);
  });

  it('acha pelo nome ou pela descrição, sem ligar para acento nem maiúscula', () => {
    expect(bookFilter(rows, 'ferreiro').map((r) => r.name)).toEqual(['Ferreiro Bram']);
    expect(bookFilter(rows, 'BRACOS').map((r) => r.name)).toEqual(['Ferreiro Bram']);
    expect(bookFilter(rows, 'irmao').map((r) => r.name)).toEqual(['Vael']);
    expect(bookFilter(rows, 'ninguém')).toEqual([]);
  });

  it('o filtro de hostis deixa só quem está hostil, e combina com a busca', () => {
    const npcs = [
      { name: 'Ferreiro Bram', description: '', hostile: false },
      { name: 'Lobo cinzento', description: '', hostile: true },
      { name: 'Rato', description: '', hostile: null },
    ];
    expect(bookFilter(npcs, '', { onlyHostile: true }).map((r) => r.name)).toEqual([
      'Lobo cinzento',
    ]);
    expect(bookFilter(npcs, 'bram', { onlyHostile: true })).toEqual([]);
    expect(bookFilter(npcs, '').length).toBe(3);
  });

  it('o filtro de caídos deixa só quem está caído', () => {
    expect(bookFilter(rows, '', { onlyDown: true }).map((r) => r.name)).toEqual(['Vael']);
    expect(bookFilter(rows, 'bram', { onlyDown: true })).toEqual([]);
  });
});
