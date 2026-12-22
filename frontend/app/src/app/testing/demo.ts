import type {
  ArchivedLog,
  ArchivedTable,
  BookView,
  EditorTable,
  CampaignSummary,
  Campaign,
  Character,
  CampaignView,
  GameState,
  RulesView,
  ChatMessageView,
  ConversationView,
  EventView,
  EventsView,
  GameStatus,
  PlayerStateView,
  TableView,
} from '@contract/api_responses';
import { rulesView } from './fixtures';
import type { FakeMoment, FakeServer, FakeTable } from './fake-backend';
import type { StoredTable } from '../core/session/session-entry';

/**
 * Os dados de mentira da mesa para as stories das telas (a mesa em jogo, o lobby, o desfecho, a ficha, o Livro): um
 * grupo, uma cena e uma história pequena, ditos pelo servidor de mentira (`testing/fake-backend.ts`). Só para o catálogo.
 */
export const DEMO_TABLE = 'a1b2c3d4e5f60718';
const CAMPAIGN_ID = 'sombra-do-vale';

/** Quem está sentado na mesa. Você é a Mira. */
export const CAST = {
  host: { id: 'p1', name: 'Lia' },
  mira: { id: 'p2', name: 'Mira' },
  zed: { id: 'p3', name: 'Zed' },
  ana: { id: 'p4', name: 'Ana' },
} as const;

/** A mesa da Mira guardada neste navegador; `token` é o de convidado, ou `null` quando ela entra pela conta. */
function seatPlayer(token: string | null): Record<string, StoredTable> {
  return {
    [DEMO_TABLE]: {
      token,
      playerId: CAST.mira.id,
      role: 'player',
      title: 'A Sombra do Vale',
      campaignId: CAMPAIGN_ID,
      savedAt: 1,
    },
  };
}

/** A mesa guardada neste navegador: a Mira, jogando como convidada. */
export const SEAT_PLAYER: Record<string, StoredTable> = seatPlayer('token-de-mentira');

/** A mesa da Mira aberta por conta, e não por link de convidado: sem token guardado, o app fala como a conta dela. */
export const SEAT_PLAYER_BY_ACCOUNT: Record<string, StoredTable> = seatPlayer(null);

/** Um personagem do grupo, com os atributos de sempre e a vida que a story pede. */
export function character(
  id: string,
  name: string,
  hp: number,
  over: Partial<Character> = {},
): Character {
  return {
    id,
    name,
    attributes: { FOR: 3, AGI: 2 },
    hp,
    max_hp: 10,
    resources: {},
    inventory: [],
    sheet: {},
    ...over,
  };
}

/** O grupo: a Mira (você), o Zed e a Ana, com a vida de cada um. */
export function party(
  hp: { mira?: number; zed?: number; ana?: number } = {},
): Record<string, Character> {
  return {
    mira: character('mira', 'Mira', hp.mira ?? 7),
    zed: character('zed', 'Zed', hp.zed ?? 5),
    ana: character('ana', 'Ana', hp.ana ?? 8),
  };
}

/** O estado da partida como o jogador o vê: o turno, o grupo e o que se sabe dos NPCs. */
export function state(
  turn: number,
  characters: Record<string, Character> = party(),
): PlayerStateView {
  return {
    state_version: 1,
    campaign_id: CAMPAIGN_ID,
    turn,
    current_location_id: 'ponte',
    characters,
    npcs: {
      lobo: { alive: true, hp: 6, max_hp: 6, hostile: true, resources: {} },
      vael: { alive: true, hp: 8, max_hp: 8, hostile: false, resources: {} },
    },
    beats: {},
    revealed_facts: {},
  };
}

/** O aviso do mestre de IA ligado: a mesa passa a ter "Falar" e o texto livre. */
export const WITH_AI = {
  enabled: true,
  description: 'um modelo local',
  notice: null,
  secrets: false,
} as const;
/** A mesa como a Mira a vê: no turno `turn`, com quem já agiu e o estado da partida. Sem mestre de IA, a menos que a story ligue. */
export function table(over: Partial<TableView> = {}, turn = 3): TableView {
  return {
    table_id: DEMO_TABLE,
    role: 'player',
    campaign: {
      id: CAMPAIGN_ID,
      title: 'A Sombra do Vale',
      premise: 'Um culto antigo desperta sob o vale.',
    },
    players: [
      { ...CAST.host, role: 'host', character_ids: [] },
      { ...CAST.mira, role: 'player', character_ids: ['mira'] },
      { ...CAST.zed, role: 'player', character_ids: ['zed'] },
      { ...CAST.ana, role: 'player', character_ids: ['ana'] },
    ],
    turn_policy: 'one_action_per_character',
    acted: {},
    revision: 12,
    status: 'active' as GameStatus,
    phase: 'running',
    elapsed_seconds: 1380,
    llm: { enabled: false, description: null, notice: null, secrets: false },
    rest_block: '',
    you: CAST.mira.id,
    actions: [],
    state: state(turn),
    ...over,
  };
}

/** O lugar da cena: a ponte, com uma saída. */
export const CAMPAIGN: CampaignView = {
  id: CAMPAIGN_ID,
  title: 'A Sombra do Vale',
  premise: 'Um culto antigo desperta sob o vale.',
  location: {
    id: 'ponte',
    name: 'A ponte de pedra',
    description:
      'Uma ponte estreita sobre o rio, coberta de névoa. Do outro lado, a trilha sobe para o vale.',
    exits: [{ id: 'vale', name: 'O vale' }],
  },
  npcs: [
    { id: 'vael', name: 'Irmão Vael' },
    { id: 'lobo', name: 'Lobo cinzento' },
  ],
  beats: [{ id: 'chegada', title: 'Chegar à ponte' }],
  facts: [],
};

/** Um evento do log, com os padrões das histórias de demonstração. */
export function event(index: number, turn: number, over: Partial<EventView>): EventView {
  return {
    index,
    turn,
    kind: 'move',
    text: '',
    prose: '',
    narration: null,
    outcome: null,
    d20: null,
    d6: null,
    fallen: null,
    ...over,
  };
}

/** A história até agora: a chegada e uma briga na ponte. */
export const HISTORY: EventView[] = [
  event(1, 1, {
    text: 'O grupo chega à ponte de pedra.',
    prose: 'A névoa sobe do rio e o grupo chega à ponte de pedra, que range sob o vento.',
  }),
  event(2, 2, {
    kind: 'check',
    text: 'Mira testa Agilidade: sucesso.',
    prose: 'Mira cruza as pedras escorregadias sem tirar os olhos da outra margem.',
    outcome: 'success',
    d6: [4, 5],
    fallen: null,
  }),
  event(3, 2, {
    kind: 'damage',
    text: 'O lobo cinzento morde Zed: 3 de dano.',
    prose: 'Um lobo cinzento salta da neblina e fecha a mandíbula no braço de Zed.',
    outcome: 'damage',
  }),
  event(4, 3, {
    kind: 'check',
    text: 'Ana ataca o lobo: acerta.',
    prose: 'Ana gira o cajado e acerta o flanco do lobo, que recua rosnando.',
    outcome: 'hit',
    d6: [3, 6],
    fallen: null,
  }),
];

/** O que o servidor entrega do fluxo ao vivo: o histórico até a revisão `revision` e, se houver, falas e chat. */
export function events(
  revision = 12,
  list: EventView[] = HISTORY,
  extra: Partial<EventsView> = {},
): EventsView {
  return {
    revision,
    events: list,
    talk: [],
    talk_seq: 0,
    chat: [],
    chat_seq: 0,
    speaking: null,
    draft: null,
    draft_seq: 0,
    ...extra,
  };
}

/** A conversa do grupo, com o que dizem entre si (só para o grupo, fora do mestre). */
export const CHAT: ChatMessageView[] = [
  {
    seq: 1,
    player_id: 'p3',
    name: 'Zed',
    role: 'player',
    text: 'Eu seguro a ponte, vão vocês.',
    to: null,
    to_name: null,
    at: 1,
  },
  {
    seq: 2,
    player_id: 'p1',
    name: 'Lia',
    role: 'host',
    text: 'Cuidado com a névoa: ela esconde os degraus.',
    to: null,
    to_name: null,
    at: 2,
  },
];

/** O que o Irmão Vael aceita conversar: dois assuntos, um deles com teste. */
export const VAEL: ConversationView = {
  npc_id: 'vael',
  npc_name: 'Irmão Vael',
  mode: 'both',
  here: true,
  open_topics: [
    {
      id: 'culto',
      label: 'O que ele sabe do culto',
      check: true,
      check_skill: 'Persuadir',
      costs_action: false,
    },
    {
      id: 'ponte',
      label: 'Quem vigia a ponte',
      check: false,
      check_skill: null,
      costs_action: false,
    },
  ],
  exchanges: [],
};

/** O que chega depois que a mesa abriu: o Zed derruba o lobo e o mestre fecha a cena (a revelação em andamento). */
export function arrival(at = 2000): FakeMoment {
  const next = event(5, 3, {
    kind: 'damage',
    text: 'Zed acerta o lobo: 6 de dano. O lobo cai.',
    prose: 'Zed aproveita a brecha e crava a lança no lobo, que tomba na ponte sem um som.',
    outcome: 'hit',
    d6: [5, 4],
    fallen: null,
  });
  return {
    at,
    events: events(13, [...HISTORY, next], {
      talk: [
        {
          seq: 1,
          after: 5,
          to: 'zed',
          text: 'O silêncio volta à ponte, quebrado só pelo rio lá embaixo. A névoa começa a abrir.',
        },
      ],
      talk_seq: 1,
    }),
    table: table({
      revision: 13,
      acted: { mira: 3, ana: 3, zed: 3 },
      state: {
        ...state(3),
        npcs: {
          lobo: { alive: false, hp: 0, max_hp: 6, hostile: true, resources: {} },
          vael: { alive: true, hp: 8, max_hp: 8, hostile: false, resources: {} },
        },
      },
    }),
  };
}

/** O lobo derruba o Zed (vai a 0 de vida): a vela se acende depois do texto, e a linha dele na faixa fica cinza. */
export function downArrival(at = 2000): FakeMoment {
  const next = event(5, 3, {
    kind: 'damage',
    text: 'O lobo morde Zed: 5 de dano, fora de combate.',
    prose: 'O lobo salta, e Zed cai de joelhos na pedra molhada, sem ar.',
    outcome: 'incapacitated',
    fallen: { kind: 'character', id: 'zed', skull: false },
  });
  return {
    at,
    events: events(13, [...HISTORY, next]),
    table: table({
      revision: 13,
      acted: { mira: 3, ana: 3, zed: 3 },
      state: state(3, party({ zed: 0 })),
    }),
  };
}

/** O Lobo cinzento, que o autor marcou, morre: depois do texto, a caveira dele cai por cima da história. */
export function markedDeathArrival(at = 2000): FakeMoment {
  const next = event(5, 3, {
    kind: 'damage',
    text: 'Zed acerta o lobo: 6 de dano. O lobo cai.',
    prose: 'Zed crava a lança no lobo, que tomba na ponte sem um som.',
    outcome: 'incapacitated',
    fallen: { kind: 'npc', id: 'lobo', skull: true },
  });
  return {
    at,
    events: events(13, [...HISTORY, next]),
    table: table({
      revision: 13,
      acted: { mira: 3, ana: 3, zed: 3 },
      state: {
        ...state(3),
        npcs: {
          lobo: { alive: false, hp: 0, max_hp: 6, hostile: true, resources: {} },
          vael: { alive: true, hp: 8, max_hp: 8, hostile: false, resources: {} },
        },
      },
    }),
  };
}

/** O último do grupo cai e a partida está perdida: uma caveira por personagem, e só depois o cartão de Derrota. */
export function defeatArrival(at = 2000): FakeMoment {
  const next = event(5, 3, {
    kind: 'damage',
    text: 'O lobo morde Ana: 8 de dano, fora de combate.',
    prose: 'O lobo derruba Ana, e a ponte fica em silêncio.',
    outcome: 'incapacitated',
    fallen: { kind: 'character', id: 'ana', skull: false },
  });
  return {
    at,
    events: events(13, [...HISTORY, next]),
    table: table({
      revision: 13,
      status: 'lost',
      state: state(3, party({ mira: 0, zed: 0, ana: 0 })),
    }),
  };
}

/** O que a mesa tem para a tela ler: regras, campanha, histórico e, se houver, o que acontece depois. */
export function demoTable(
  view: TableView = table(),
  moments: FakeMoment[] = [],
  history: EventsView = events(),
  extra: Partial<FakeTable> = {},
): FakeTable {
  return {
    table: view,
    rules: rulesView(),
    campaign: CAMPAIGN,
    events: history,
    moments,
    conversations: {
      vael: VAEL,
      lobo: { ...VAEL, npc_id: 'lobo', npc_name: 'Lobo cinzento', open_topics: [] },
    },
    ...extra,
  };
}

/** O servidor de mentira com esta mesa e a campanha no catálogo. */
export function demoServer(data: FakeTable): FakeServer {
  return {
    tables: { [DEMO_TABLE]: data },
    campaigns: [{ id: CAMPAIGN_ID, title: 'A Sombra do Vale', premise: CAMPAIGN.premise }],
  };
}

/** A mesa guardada pela Lia, a anfitriã: com o código do convite (ou sem ele, como quem abriu a mesa em outro aparelho). */
export function seatHost(invite: string | null = 'c0d1g0d3c0nv1t3'): Record<string, StoredTable> {
  return {
    [DEMO_TABLE]: {
      token: 'token-de-mentira',
      playerId: CAST.host.id,
      role: 'host',
      title: 'A Sombra do Vale',
      campaignId: CAMPAIGN_ID,
      ...(invite === null ? {} : { invite }),
      savedAt: 1,
    },
  };
}

/** Quem já criou personagem no lobby: o id do jogador e o personagem dele (os demais ainda estão sem). */
export type LobbyCrew = Partial<Record<'mira' | 'zed' | 'ana', true>>;

/**
 * A sala de espera: a partida ainda não começou e cada jogador listado aparece com o personagem que já criou.
 * `you` é quem olha a tela (a anfitriã Lia ou a Mira); `crew` diz quem já criou o personagem; `seated` quantos entraram.
 */
export function lobbyTable(
  you: 'host' | 'mira',
  crew: LobbyCrew,
  seated: ('mira' | 'zed' | 'ana')[] = ['mira', 'zed', 'ana'],
): TableView {
  const names = { mira: 'Mira', zed: 'Zed', ana: 'Ana' } as const;
  const made = seated.filter((who) => crew[who]);
  return table({
    role: you === 'host' ? 'host' : 'player',
    you: you === 'host' ? CAST.host.id : CAST.mira.id,
    phase: 'lobby',
    status: 'active' as GameStatus,
    elapsed_seconds: 0,
    players: [
      { ...CAST.host, role: 'host', character_ids: [] },
      ...seated.map((who) => ({
        ...CAST[who],
        role: 'player' as const,
        character_ids: crew[who] ? [who] : [],
      })),
    ],
    state: state(0, Object.fromEntries(made.map((who) => [who, character(who, names[who], 10)]))),
  });
}

/** Como a partida terminou: o grupo venceu, caiu, ou o anfitrião encerrou. */
export type Ending = 'won' | 'lost' | 'ended';

/**
 * A mesa depois do fim: `won` e `lost` vêm do estado da partida; `ended` é o anfitrião encerrando no meio. `marks` liga
 * os marcos da campanha (dois de três cumpridos); sem eles a linha "Marcos concluídos" some do cartão.
 */
export function endedTable(ending: Ending, you: 'host' | 'mira', marks = true): TableView {
  const fallen = ending === 'lost';
  return table({
    role: you === 'host' ? 'host' : 'player',
    you: you === 'host' ? CAST.host.id : CAST.mira.id,
    phase: 'ended',
    status: (ending === 'ended' ? 'active' : ending) as GameStatus,
    elapsed_seconds: 2712,
    state: {
      ...state(9, fallen ? party({ mira: 0, zed: 0, ana: 0 }) : party({ mira: 6, zed: 4, ana: 7 })),
      beats: marks ? { chegada: 'done', ponte: 'done', vale: 'active' } : {},
    },
  });
}

/** As regras com o que o autor pode acrescentar à ficha: um recurso (Mana) e três campos (texto, nota e escolha). */
export function richRules(): RulesView {
  return {
    ...rulesView(),
    name: 'Devaneio Arcano',
    resources: [
      {
        id: 'mana',
        name: 'Mana',
        description: 'Gasta nos feitiços.',
        min: 0,
        max: 5,
        visible_to: 'all',
      },
    ],
    sheet: [
      {
        id: 'origem',
        name: 'Origem',
        description: 'De onde você vem.',
        kind: 'text',
        options: [],
        max_length: 60,
        visible_to: 'all',
      },
      {
        id: 'postura',
        name: 'Postura',
        description: 'Como você encara o perigo.',
        kind: 'choice',
        options: ['Cautelosa', 'Destemida', 'Curiosa'],
        max_length: null,
        visible_to: 'all',
      },
      {
        id: 'segredo',
        name: 'Segredo',
        description: 'Só você e o anfitrião leem.',
        kind: 'note',
        options: [],
        max_length: 280,
        visible_to: 'owner',
      },
    ],
    starting_kit: ['Lança curta', 'Corda'],
  };
}

/** A Mira com a ficha preenchida: vida, mana, três itens e os campos do autor. */
export const MIRA_COMPLETA: Character = character('mira', 'Mira', 7, {
  attributes: { FOR: 3, AGI: 2 },
  resources: { mana: 3 },
  inventory: ['punhos', 'Corda de seda', 'Amuleto do vale'],
  sheet: {
    origem: 'Órfã do vale',
    postura: 'Cautelosa',
    segredo: 'Viu o culto acender a primeira vela.',
  },
});

/** A Mira recém-criada: nada além do que o sistema dá, sem itens e com os campos em branco. */
export const MIRA_VAZIA: Character = character('mira', 'Mira', 10, {
  inventory: [],
  resources: { mana: 5 },
  sheet: {},
});

/** A mesa em jogo com a Mira trocada por `mira`, para a página da ficha e as folhas de ação. */
export function tableWith(mira: Character): TableView {
  return table({ state: state(3, { ...party(), mira }) });
}

/** O Livro que o grupo já escreveu ao longo da partida: dois locais, três NPCs, marcos, fatos e a crônica. */
export const BOOK_GROUP: BookView = {
  locations: [
    {
      id: 'vila',
      name: 'Vila do Vale',
      description: 'Casas de pedra apertadas em volta de uma forja que nunca apaga.',
      current: false,
    },
    {
      id: 'ponte',
      name: 'A ponte de pedra',
      description: 'Uma ponte estreita sobre o rio, coberta de névoa.',
      current: true,
    },
  ],
  npcs: [
    {
      id: 'vael',
      name: 'Irmão Vael',
      description: 'Monge magro, de olhos sempre baixos.',
      here: true,
      hostile: false,
      fallen: false,
    },
    {
      id: 'lobo',
      name: 'Lobo cinzento',
      description: 'Um lobo grande, de pelo cor de cinza.',
      here: true,
      hostile: true,
      fallen: false,
    },
    {
      id: 'bram',
      name: 'Bram',
      description: 'O ferreiro da vila, de braços largos.',
      here: false,
      hostile: false,
      fallen: false,
    },
  ],
  beats: [{ id: 'chegada', title: 'Chegar à ponte' }],
  facts: [
    { id: 'culto', text: 'O culto se reúne sob o vale quando a névoa sobe.', about: null },
    { id: 'chave', text: 'Bram guarda uma chave que não é dele.', about: 'bram' },
  ],
  lore: [
    {
      id: 'vale',
      title: 'O vale antes da névoa',
      text: 'Dizem que o vale era verde até a primeira vela apagar.',
    },
    { id: 'ponte', title: 'A ponte', text: 'Construída por quem não voltou para ver o resultado.' },
  ],
};

/** O Livro de um grupo que acabou de chegar: só onde está, sem NPCs, marcos, fatos nem crônica. */
export const BOOK_EMPTY: BookView = {
  locations: [
    {
      id: 'ponte',
      name: 'A ponte de pedra',
      description: 'Uma ponte estreita sobre o rio, coberta de névoa.',
      current: true,
    },
  ],
  npcs: [],
  beats: [],
  facts: [],
  lore: [],
};

/** A campanha inteira, como só o anfitrião a vê: com facções, notas privadas e os fatos ainda ocultos. */
export const HOST_CAMPAIGN: Campaign = {
  schema_version: 1,
  id: CAMPAIGN_ID,
  title: 'A Sombra do Vale',
  premise: 'Um culto antigo desperta sob o vale.',
  rules_id: 'default',
  narration_id: 'default',
  start_location_id: 'vila',
  resources: [],
  rules: [],
  actions: [],
  sheet: [],
  starting_kit: [],
  test_skills: [],
  dice_animation: true,
  locations: [
    {
      id: 'vila',
      name: 'Vila do Vale',
      description: 'Casas de pedra em volta de uma forja que nunca apaga.',
      connections: ['ponte'],
      private_notes: ['Há um túnel sob a forja.'],
    },
    {
      id: 'ponte',
      name: 'A ponte de pedra',
      description: 'Uma ponte estreita sobre o rio.',
      connections: ['vila'],
      private_notes: [],
    },
  ],
  factions: [
    {
      id: 'culto',
      name: 'Culto da Vela',
      description: 'Acendem uma vela por noite sob o vale.',
      goals: ['Acender a última vela'],
      private_notes: ['O líder é Bram.'],
    },
  ],
  npcs: [
    {
      id: 'vael',
      name: 'Irmão Vael',
      description: 'Monge magro, de olhos sempre baixos.',
      location_id: 'ponte',
      faction_id: null,
      private_notes: ['Quer fugir do culto.'],
      attributes: {},
      disposition: 1,
      weapon_id: null,
      resources: {},
      talk: null,
      death_mark: false,
    },
    {
      id: 'lobo',
      name: 'Lobo cinzento',
      description: 'Um lobo grande, de pelo cor de cinza.',
      location_id: 'ponte',
      faction_id: null,
      private_notes: [],
      attributes: {},
      disposition: -2,
      weapon_id: null,
      resources: {},
      talk: null,
      death_mark: false,
    },
    {
      id: 'bram',
      name: 'Bram',
      description: 'O ferreiro da vila.',
      location_id: 'vila',
      faction_id: 'culto',
      private_notes: ['É o líder do culto.'],
      attributes: {},
      disposition: 0,
      weapon_id: null,
      resources: {},
      talk: null,
      death_mark: false,
    },
  ],
  beats: [],
  facts: [],
  lore: [
    {
      id: 'vale',
      title: 'O vale antes da névoa',
      text: 'Dizem que o vale era verde até a primeira vela apagar.',
    },
  ],
};

/** O estado inteiro da partida, que só o anfitrião recebe (com a semente do dado e onde cada NPC está). */
export const HOST_STATE: GameState = {
  state_version: 1,
  campaign_id: CAMPAIGN_ID,
  turn: 3,
  rng_seed: 7,
  rng_draws: 12,
  current_location_id: 'ponte',
  characters: party(),
  npcs: {
    vael: {
      alive: true,
      hp: 8,
      max_hp: 8,
      attributes: {},
      resources: {},
      disposition: 1,
      location_id: 'ponte',
    },
    lobo: {
      alive: false,
      hp: 0,
      max_hp: 6,
      attributes: {},
      resources: {},
      disposition: -2,
      location_id: 'ponte',
    },
    bram: {
      alive: true,
      hp: 10,
      max_hp: 10,
      attributes: {},
      resources: {},
      disposition: 0,
      location_id: 'vila',
    },
  },
  beats: {},
  revealed_facts: {},
  known_locations: { vila: 1, ponte: 2 },
  known_npcs: { vael: 2, lobo: 2, bram: 1 },
  events: [],
};

/** As campanhas que o servidor oferece na tela inicial. */
export const CATALOG: CampaignSummary[] = [
  { id: CAMPAIGN_ID, title: 'A Sombra do Vale', premise: 'Um culto antigo desperta sob o vale.' },
  {
    id: 'torre-de-sal',
    title: 'A Torre de Sal',
    premise: 'Uma torre cresce todo ano na costa e ninguém sabe quem a ergue.',
  },
  {
    id: 'ultima-feira',
    title: 'A Última Feira',
    premise: 'Uma feira itinerante chega à cidade que esqueceu o próprio nome.',
  },
];

/** Um servidor sem nenhuma mesa aberta: só o catálogo, para a tela inicial. */
export function catalogServer(campaigns: CampaignSummary[] = CATALOG, editor = false): FakeServer {
  return { tables: {}, campaigns, editor };
}

/** Quando as mesas do servidor mudaram pela última vez (fixo, para as stories não mudarem de um dia para o outro). */
const WHEN = 1_765_000_000;

/** A outra mesa que este navegador guarda da mesma campanha: a Lia, como anfitriã, com a partida parada. */
const OTHER_TABLE = 'b2c3d4e5f6071829';

/** Duas mesas guardadas neste navegador da mesma campanha: a mais recente como jogadora e a outra como anfitriã. */
export const SEATS_TWO: Record<string, StoredTable> = {
  [DEMO_TABLE]: {
    token: 'token-de-mentira',
    playerId: CAST.mira.id,
    role: 'player',
    title: 'A Sombra do Vale',
    campaignId: CAMPAIGN_ID,
    savedAt: WHEN * 1000,
  },
  [OTHER_TABLE]: {
    token: 'token-de-mentira',
    playerId: CAST.host.id,
    role: 'host',
    title: 'A Sombra do Vale',
    campaignId: CAMPAIGN_ID,
    invite: 'c0d1g0d3c0nv1t3',
    savedAt: (WHEN - 864_000) * 1000,
  },
};

/** As mesas que o servidor tem da campanha: a da Mira, uma pausada e duas encerradas (vencida e perdida) que este navegador não tem como abrir. */
export const SERVER_TABLES: EditorTable[] = [
  {
    table_id: DEMO_TABLE,
    phase: 'running',
    ending: null,
    host_name: 'Lia',
    players: 4,
    updated_at: WHEN,
  },
  {
    table_id: 'c3d4e5f607182930',
    phase: 'paused',
    ending: null,
    host_name: 'Otto',
    players: 3,
    updated_at: WHEN - 432_000,
  },
  {
    table_id: 'f607182930415263',
    phase: 'ended',
    ending: 'won',
    host_name: 'Lia',
    players: 4,
    updated_at: WHEN - 1_000_000,
  },
  {
    table_id: '0718293041526374',
    phase: 'ended',
    ending: 'lost',
    host_name: 'Otto',
    players: 3,
    updated_at: WHEN - 1_200_000,
  },
];

/** As arquivadas: uma terminada e uma que o anfitrião largou no meio. */
export const ARCHIVED: ArchivedTable[] = [
  {
    table_id: 'd4e5f60718293041',
    phase: 'ended',
    ending: 'won',
    host_name: 'Lia',
    players: 4,
    updated_at: WHEN - 2_000_000,
    archived_at: WHEN - 1_500_000,
  },
  {
    table_id: 'e5f6071829304152',
    phase: 'running',
    ending: null,
    host_name: 'Otto',
    players: 2,
    updated_at: WHEN - 3_000_000,
    archived_at: WHEN - 2_900_000,
  },
];

/** O histórico de uma arquivada: do início ao fim da última partida. */
export const HISTORY_LOG: ArchivedLog = {
  table_id: 'd4e5f60718293041',
  turn: 3,
  events: [
    { index: 0, turn: 0, kind: 'start', text: 'O grupo chega à ponte de pedra.' },
    { index: 1, turn: 1, kind: 'check', text: 'Mira testa Agilidade: sucesso.' },
    { index: 2, turn: 2, kind: 'damage', text: 'O lobo cinzento morde Zed: 3 de dano.' },
    { index: 3, turn: 3, kind: 'attack', text: 'Ana ataca o lobo: acerta.' },
  ],
};

/** O servidor de um autor, com as mesas, as arquivadas e o histórico da campanha. */
export function authorServer(over: Partial<FakeServer> = {}): FakeServer {
  return {
    ...catalogServer(CATALOG, true),
    tables: { [DEMO_TABLE]: demoTable() },
    editorTables: { [CAMPAIGN_ID]: SERVER_TABLES },
    archivedTables: { [CAMPAIGN_ID]: ARCHIVED },
    histories: { d4e5f60718293041: HISTORY_LOG },
    ...over,
  };
}
