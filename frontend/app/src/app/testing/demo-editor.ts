import type { Beat, Campaign, FactDef, ValidationReport } from '@contract/api_responses';
import { CATALOG, HOST_CAMPAIGN, catalogServer } from './demo';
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
    editorCampaigns: CATALOG.map((one) => ({ id: one.id, title: one.title, writable: true })),
    fullCampaigns: { [AUTHOR_CAMPAIGN.id]: AUTHOR_CAMPAIGN },
    ...over,
  };
}
