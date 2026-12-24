import type { Action, Campaign, Npc, RulesView } from '@contract/api_responses';
import { beat, emptyCampaign, fact, location, npc } from '@shared/game/campaign-edit';
import { richRules } from '../demo';
import { RULES_CAMPAIGN } from '../demo-editor';

/** O sistema de regras das stories do editor: o de demonstração, sem o recurso que a campanha já define. */
export const SYSTEM: RulesView = { ...richRules(), resources: [] };

const BLESS: Action = {
  id: 'benzer',
  name: 'Benzer',
  description: 'Uma prece curta diante da vela.',
  role: 'action',
  llm: true,
  param: 'character',
  steps: [
    {
      effect: 'check',
      skill: SYSTEM.skills[0]?.id ?? '',
      difficulty: SYSTEM.difficulties[0]?.id ?? '',
      on_pass: [{ effect: 'heal', target: 'param', npc_id: null, amount: '1d4', source: 'regra' }],
      on_fail: [
        { effect: 'change_resource', target: 'actor', npc_id: null, resource: 'estresse', by: '1' },
      ],
    },
  ],
} as Action;

/** Uma campanha de tamanho comum: cinco locais, gente em cada um, três marcos, fatos, três regras e uma ação. */
export const VALE: Campaign = {
  ...RULES_CAMPAIGN,
  locations: [
    ...RULES_CAMPAIGN.locations.map((l) =>
      l.id === 'vila' ? { ...l, connections: ['ponte', 'taverna', 'forja'] } : l,
    ),
    {
      ...location('taverna', 'Taverna da Vela'),
      description: 'Um salão baixo e enfumaçado, onde ninguém senta de costas para a porta.',
      connections: ['vila'],
      private_notes: ['Marta esconde a chave da cripta atrás do balcão.'],
    },
    {
      ...location('forja', 'A forja'),
      description: 'O calor nunca acaba, nem de madrugada.',
      connections: ['vila', 'cripta'],
    },
    {
      ...location('cripta', 'Cripta sob o vale'),
      description: 'Degraus gastos descem até uma sala de velas.',
      connections: ['forja'],
    },
  ],
  npcs: [
    ...RULES_CAMPAIGN.npcs.map((n) =>
      n.id === 'bram' ? { ...n, location_id: 'forja', resources: { estresse: 4 } } : n,
    ),
    {
      ...npc('marta', 'Marta'),
      description: 'A taverneira. Ouve tudo e repete pouco.',
      location_id: 'taverna',
      private_notes: ['Sabe quem apagou a primeira vela.'],
    },
  ],
  beats: [
    ...RULES_CAMPAIGN.beats,
    {
      ...beat('ultima-vela', 'A última vela'),
      description: 'O culto tenta acender a última vela na cripta.',
      requires: ['forja-acesa'],
      activate_when: [
        {
          kind: 'any',
          of: [
            { kind: 'at_location', location_id: 'cripta' },
            { kind: 'turn_at_least', turn: 12 },
          ],
        },
      ],
      complete_when: [{ kind: 'npc_down', npc_id: 'bram' }],
    },
  ],
  facts: [
    ...RULES_CAMPAIGN.facts,
    {
      ...fact('chave', 'A chave da cripta está atrás do balcão.'),
      about: 'taverna',
      reveal_when: [{ kind: 'beat_done', beat_id: 'ponte-cruzada' }],
    },
  ],
  rules: [
    ...RULES_CAMPAIGN.rules,
    {
      id: 'medo-da-cripta',
      name: 'Medo da cripta',
      description: 'Quem já está tenso sofre ao descer.',
      on: { event: 'move', to_location_id: 'cripta', from_location_id: null },
      when: [
        {
          kind: 'any',
          of: [
            {
              kind: 'resource_at_least',
              who: 'any_character',
              npc_id: null,
              resource: 'estresse',
              value: 3,
            },
            { kind: 'not', condition: { kind: 'npc_down', npc_id: 'bram' } },
          ],
        },
      ],
      do: [
        {
          effect: 'change_resource',
          target: 'each_character',
          npc_id: null,
          resource: 'estresse',
          by: '1',
        },
        { effect: 'reveal_fact', fact_id: 'tunel' },
      ],
      otherwise: [],
      cycle_ack: null,
    },
  ],
  actions: [BLESS],
} as Campaign;

const NAMES = ['Ana', 'Bento', 'Cora', 'Davi', 'Elza', 'Fausto', 'Gil', 'Hilda', 'Ivo'];
const TRADES = ['a moleira', 'o coveiro', 'a parteira', 'o barqueiro'];
const CROWD: Npc[] = Array.from({ length: 36 }, (_, i) => ({
  ...npc(`npc-${i}`, `${NAMES[i % NAMES.length]}, ${TRADES[Math.floor(i / NAMES.length)]}`),
  location_id: VALE.locations[i % VALE.locations.length]?.id ?? null,
}));

/** Uma campanha grande: a mesma, com 40 NPCs. */
export const CROWDED: Campaign = { ...VALE, npcs: [...VALE.npcs, ...CROWD] };

/** Uma campanha nova: só o primeiro local, com que toda campanha nasce. */
export const EMPTY: Campaign = emptyCampaign('nova', 'Nova campanha');

/** A mesma campanha com um NPC num local que não existe mais: o erro que impede de gravar. */
export const BROKEN: Campaign = {
  ...VALE,
  npcs: VALE.npcs.map((n) => (n.id === 'marta' ? { ...n, location_id: 'moinho' } : n)),
};
