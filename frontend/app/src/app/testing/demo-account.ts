import type {
  FriendsList,
  InviteView,
  LibraryCharacterView,
  MyTable,
  SessionView,
} from '@contract/api_responses';
import type { FakeAccounts } from './fake-accounts';
import { catalogServer } from './demo';
import type { FakeServer } from './fake-backend';

/** Quando as coisas da conta mudaram (fixo, para as stories não mudarem de um dia para o outro). */
const WHEN = 1_765_000_000;

const MY_TABLES: MyTable[] = [
  {
    table_id: 'a1b2c3d4e5f60718',
    campaign_id: 'sombra-do-vale',
    title: 'A Sombra do Vale',
    role: 'player',
    player_id: 'p-mira',
    player_name: 'Mira',
    phase: 'running',
    ending: null,
    updated_at: WHEN,
  },
  {
    table_id: 'b2c3d4e5f6071829',
    campaign_id: 'torre-de-sal',
    title: 'A Torre de Sal',
    role: 'host',
    player_id: 'p-lia',
    player_name: 'Lia',
    phase: 'paused',
    ending: null,
    updated_at: WHEN - 432_000,
  },
  {
    table_id: 'c3d4e5f607182930',
    campaign_id: 'sombra-do-vale',
    title: 'A Sombra do Vale',
    role: 'host',
    player_id: 'p-lia-2',
    player_name: 'Lia',
    phase: 'ended',
    ending: 'won',
    updated_at: WHEN - 1_000_000,
  },
  {
    table_id: 'd4e5f60718293041',
    campaign_id: 'torre-de-sal',
    title: 'A Torre de Sal',
    role: 'player',
    player_id: 'p-mira-2',
    player_name: 'Mira',
    phase: 'ended',
    ending: 'lost',
    updated_at: WHEN - 2_000_000,
  },
];

const MY_SESSIONS: SessionView[] = [
  {
    id: 's1',
    label: 'Firefox em Linux',
    created_at: WHEN - 86_400,
    last_seen_at: WHEN,
    current: true,
  },
  {
    id: 's2',
    label: 'Chrome em Android',
    created_at: WHEN - 1_000_000,
    last_seen_at: WHEN - 200_000,
    current: false,
  },
];

const MY_FRIENDS: FriendsList = {
  friends: [
    { id: 'acc-ana', handle: 'ana', display_name: 'Ana' },
    { id: 'acc-zed', handle: 'zed', display_name: 'Zed' },
  ],
  incoming: [{ id: 'acc-otto', handle: 'otto', display_name: 'Otto' }],
  outgoing: [{ id: 'acc-bia', handle: 'bia', display_name: 'Bia' }],
};

const MY_INVITES: InviteView[] = [
  {
    table_id: 'c3d4e5f607182930',
    title: 'A Última Feira',
    host_name: 'Otto',
    players: 3,
    created_at: WHEN - 3600,
  },
];

const MY_CHARACTERS: LibraryCharacterView[] = [
  {
    id: 'lib-mira',
    name: 'Mira',
    system_id: 'devaneio',
    attributes: { forca: 1, agilidade: 3, mente: 2 },
    sheet: { historia: 'Cresceu entre as barcas do rio.' },
    inventory: ['Corda', 'Lanterna'],
    origin_title: 'A Sombra do Vale',
    updated_at: WHEN,
  },
  {
    id: 'lib-vael',
    name: 'Vael',
    system_id: 'devaneio',
    attributes: { forca: 3, agilidade: 1, mente: 1 },
    sheet: {},
    inventory: [],
    origin_title: 'A Torre de Sal',
    updated_at: WHEN - 600_000,
  },
];

/** A conta da Lia, logada, com mesas, aparelhos, amigos, um convite e dois personagens guardados. */
export const ACCOUNT_FULL: FakeAccounts = {
  state: 'signed',
  tables: MY_TABLES,
  sessions: MY_SESSIONS,
  friends: MY_FRIENDS,
  invites: MY_INVITES,
  characters: MY_CHARACTERS,
};

/** A mesma conta recém-criada: tudo vazio, só o aparelho de agora. */
export const ACCOUNT_NEW: FakeAccounts = {
  state: 'signed',
  sessions: MY_SESSIONS.filter((session) => session.current),
};

/** O servidor com estas contas e o catálogo de sempre. */
export function accountServer(accounts: FakeAccounts): FakeServer {
  return { ...catalogServer(), accounts };
}

/** A conta da Lia com a biblioteca para escolher um personagem na criação, e o que cada um vira nesta mesa. */
export const ACCOUNT_LIBRARY: FakeAccounts = {
  ...ACCOUNT_FULL,
  fits: {
    'lib-mira': {
      name: 'Mira',
      attributes: { FOR: 1, AGI: 3 },
      sheet: { origem: 'Cresceu entre as barcas do rio.' },
      inventory: ['Corda', 'Lanterna'],
      left_out: ['Lanterna (a campanha não tem)'],
    },
    'lib-vael': {
      name: 'Vael',
      attributes: { FOR: 3, AGI: 1 },
      sheet: {},
      inventory: [],
      left_out: [],
    },
  },
};
