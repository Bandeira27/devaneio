import type { Campaign, GameState } from '@contract/api_responses';
import { hostCampaign, hostState as state } from '../../testing/fixtures';
import { bookFilter, hostBookOf } from './book';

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
      hp: 6,
      maxHp: 8,
      alive: true,
      disposition: 2,
      notes: ['é do culto'],
    });
    expect(book?.npcs[1]).toMatchObject({ location: 'sem local', alive: false });
  });

  it('NPC sem estado na partida conta como de pé, não como caído', () => {
    const sem = state();
    delete (sem.npcs as Record<string, unknown>)['monge'];
    expect(hostBookOf(hostCampaign, sem)?.npcs[1]).toMatchObject({ alive: true, maxHp: 0 });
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

  it('o filtro de caídos deixa só quem está caído', () => {
    expect(bookFilter(rows, '', { onlyDown: true }).map((r) => r.name)).toEqual(['Vael']);
    expect(bookFilter(rows, 'bram', { onlyDown: true })).toEqual([]);
  });
});
