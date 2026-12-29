import type {
  Beat,
  Campaign,
  CampaignDraft,
  FactDef,
  PreviewView,
  Resource,
  Rule,
  RulePhrase,
  ValidationReport,
} from '@contract/api_responses';
import { CAMPAIGN, CATALOG, HOST_CAMPAIGN, catalogServer, richRules } from './demo';
import type { FakeServer } from './fake-backend';
import { LLM_NONE, type FakeLlm } from './fake-llm';

const BEATS: Beat[] = [
  {
    id: 'ponte-cruzada',
    title: 'A ponte cruzada',
    description: 'O grupo chega à ponte de pedra e encontra o monge.',
    requires: [],
    activate_when: [{ kind: 'at_location', location_id: 'ponte' }],
    complete_when: [{ kind: 'npc_down', npc_id: 'lobo' }],
    private_notes: ['O lobo guarda o caminho do túnel.'],
  },
  {
    id: 'forja-acesa',
    title: 'A forja acesa',
    description: 'Bram revela o que a vela esconde.',
    requires: ['ponte-cruzada'],
    activate_when: [{ kind: 'beat_done', beat_id: 'ponte-cruzada' }],
    complete_when: [{ kind: 'turn_at_least', turn: 8 }],
    private_notes: [],
  },
];

const FACTS: FactDef[] = [
  {
    id: 'bram-lidera',
    text: 'Bram é o líder do culto.',
    about: 'bram',
    reveal_when: [{ kind: 'beat_done', beat_id: 'forja-acesa' }],
  },
  { id: 'tunel', text: 'Existe um túnel sob a forja.', about: null, reveal_when: [] },
];

/** A campanha do autor por inteiro: a da mesa, com marcos e fatos para as seções terem o que mostrar. */
export const AUTHOR_CAMPAIGN: Campaign = { ...HOST_CAMPAIGN, beats: BEATS, facts: FACTS };

/** A conferência do editor com um erro que impede de gravar e dois avisos de autoria. */
export const REPORT_PROBLEMS: ValidationReport = {
  ok: false,
  errors: [
    {
      path: 'locations.1.connections.0',
      message: 'Local "A ponte de pedra": a conexão "vale" não existe.',
      kind: 'general',
      rules: [],
      detail: 'a conexão "vale" não existe.',
      about: [],
    },
  ],
  findings: [
    {
      level: 'aviso',
      text: 'O marco "A forja acesa" nunca é ativado.',
      about: [{ kind: 'beat', id: 'forja-acesa' }],
    },
    {
      level: 'aviso',
      text: 'O fato "O túnel" não tem quem o revele.',
      about: [{ kind: 'fact', id: 'tunel' }],
    },
  ],
  rules: [],
  cycles: [],
  actions: [],
};

/** O servidor de quem hospeda a máquina com o editor ligado e as campanhas do catálogo para editar. */
export function editorServer(
  over: Partial<FakeServer> = {},
  llm: FakeLlm = { view: LLM_NONE },
): FakeServer {
  return {
    ...catalogServer(CATALOG, true),
    editor: true,
    llm,
    editorCampaigns: CATALOG.map((one) => ({
      id: one.id,
      title: one.title,
      writable: true,
      version: 'v1',
    })),
    fullCampaigns: { [AUTHOR_CAMPAIGN.id]: AUTHOR_CAMPAIGN },
    ...over,
  };
}

const RESOURCES: Resource[] = [
  {
    id: 'estresse',
    name: 'Estresse',
    description: 'O quanto o grupo aguenta.',
    min: 0,
    max: 6,
    default: 0,
    visible_to: 'all',
  },
  {
    id: 'mana',
    name: 'Mana',
    description: 'Gasta nos feitiços.',
    min: 0,
    max: 5,
    default: 5,
    visible_to: 'owner',
  },
];

const RULES: Rule[] = [
  {
    id: 'ruinas-pesam',
    name: 'A ponte pesa',
    description: 'Quem atravessa a ponte sente o vale olhando.',
    on: { event: 'move', to_location_id: 'ponte', from_location_id: null },
    when: [],
    do: [
      {
        target: 'each_character',
        npc_id: null,
        effect: 'change_resource',
        resource: 'estresse',
        by: '1',
      },
    ],
    otherwise: [],
    cycle_ack: null,
  },
  {
    id: 'vael-cai',
    name: 'O túnel aparece',
    description: 'Com o monge caído, o túnel sob a forja é achado.',
    on: { event: 'damage' },
    when: [{ kind: 'npc_down', npc_id: 'vael' }],
    do: [{ effect: 'reveal_fact', fact_id: 'tunel' }],
    otherwise: [],
    cycle_ack: null,
  },
];

/** A campanha com recursos, campos de ficha, kit e duas regras "quando… então…", para as seções de regras. */
export const RULES_CAMPAIGN: Campaign = {
  ...AUTHOR_CAMPAIGN,
  resources: RESOURCES,
  sheet: richRules().sheet,
  starting_kit: ['Lança curta', 'Corda'],
  rules: RULES,
};

const PHRASES: RulePhrase[] = [
  {
    id: 'ruinas-pesam',
    name: 'A ponte pesa',
    origin: 'campaign',
    phrase: 'Quando o grupo chegar à ponte de pedra, cada personagem ganha 1 de Estresse.',
  },
  {
    id: 'vael-cai',
    name: 'O túnel aparece',
    origin: 'campaign',
    phrase:
      'Quando houver dano e o Irmão Vael estiver caído, o fato "Existe um túnel sob a forja." é revelado.',
  },
];

/** A conferência sem erros, com as regras escritas em frase. */
export const REPORT_RULES: ValidationReport = {
  ok: true,
  errors: [],
  findings: [],
  rules: PHRASES,
  cycles: [],
  actions: [],
};

/** As duas regras uma puxando a outra: um erro que impede de gravar até o autor confirmar o ciclo. */
export const REPORT_CYCLE: ValidationReport = {
  ok: false,
  errors: [
    {
      path: 'rules.0',
      message: 'As regras "A ponte pesa" e "O túnel aparece" se puxam em roda.',
      kind: 'rule_cycle',
      rules: ['ruinas-pesam', 'vael-cai'],
      detail: 'se puxam em roda.',
      about: [],
    },
  ],
  findings: [],
  rules: PHRASES,
  cycles: [{ rules: ['ruinas-pesam', 'vael-cai'], confirmed: false }],
  actions: [],
};

/** O que o jogador, o mestre de IA e o copiloto recebem desta campanha. */
export const PREVIEW: PreviewView = {
  player: CAMPAIGN,
  llm: 'Campanha "A Sombra do Vale". Local atual: Vila do Vale. NPCs presentes: Bram.',
  llm_secrets: 'Notas privadas: há um túnel sob a forja. Bram é o líder do culto.',
  copilot_chars: 1840,
  copilot_limit: 8000,
  rules: PHRASES,
};

/** O rascunho que a IA devolve de um texto: a campanha do autor, conferida, sem reparos. */
export const DRAFT: CampaignDraft = {
  campaign: AUTHOR_CAMPAIGN,
  report: REPORT_RULES,
  repaired: false,
};
