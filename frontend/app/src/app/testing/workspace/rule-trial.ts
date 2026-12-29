import type { Campaign, RuleTrialView, TrialKnob } from '@contract/api_responses';
import { VALE } from './campaign';

/** Respostas do teste de uma regra para as stories e os specs, como o servidor as dá para a campanha de exemplo. */

export const STRESS_KNOB: TrialKnob = {
  id: 'resource:character:estresse',
  label: 'Estresse do personagem',
  value: 0,
  min: 0,
  max: 6,
  options: [],
};
export const BRAM_KNOB: TrialKnob = {
  id: 'npc_down:bram',
  label: 'Bram',
  value: 'no',
  min: null,
  max: null,
  options: [
    { value: 'no', label: 'De pé' },
    { value: 'yes', label: 'Caído' },
  ],
};
const TUNNEL = 'Revelado: Existe um túnel sob a forja.';

/** "Medo da cripta" com o Estresse e o Bram dados. */
function fear(stress: number, bramDown: boolean): RuleTrialView {
  const fires = stress >= 3 || !bramDown;
  const chained = fires && stress + 1 >= 3;
  return {
    trigger: 'Quando o grupo for para Cripta sob o vale',
    event: 'O grupo vai de A forja para Cripta sob o vale.',
    problem: null,
    knobs: [
      { ...STRESS_KNOB, value: stress },
      { ...BRAM_KNOB, value: bramDown ? 'yes' : 'no' },
    ],
    outcome: {
      ran: fires ? 'then' : 'none',
      conditions: [
        {
          text: 'Ao menos uma destas valer',
          found: '',
          holds: fires,
          inner: [
            {
              text: 'Algum personagem tiver Estresse de pelo menos 3',
              found: `está em ${stress}`,
              holds: stress >= 3,
              inner: [],
            },
            {
              text: 'Bram não tiver caído',
              found: bramDown ? 'está caído' : 'está de pé',
              holds: !bramDown,
              inner: [],
            },
          ],
        },
      ],
      changes: fires
        ? [`Estresse de Personagem de exemplo: ${stress} → ${stress + 1} (+1)`, TUNNEL]
        : [],
      others: chained
        ? [
            {
              id: 'no-limite',
              name: 'No limite dos nervos',
              changes: ['Revelado: A chave da cripta está atrás do balcão.'],
            },
          ]
        : [],
      story: chained ? ['Marco ativado: A última vela.'] : [],
      rolled: false,
    },
  };
}

export const FIRES = fear(0, false);
export const FAILS = fear(0, true);
export const CHAINS = fear(2, false);

const TURN_KNOB: TrialKnob = {
  id: 'turn',
  label: 'Turno',
  value: 5,
  min: 0,
  max: 20,
  options: [],
};

/** Uma regra que testa e rola dano. */
export const ROLLS: RuleTrialView = {
  trigger: 'Quando o grupo for para Cripta sob o vale',
  event: 'O grupo vai de A forja para Cripta sob o vale.',
  problem: null,
  knobs: [TURN_KNOB],
  outcome: {
    ran: 'then',
    conditions: [
      { text: 'O turno for 5 ou mais', found: 'está no turno 5', holds: true, inner: [] },
    ],
    changes: [
      'Personagem de exemplo testa Lutar (2d6 + FOR) contra Normal 9: 2d6 [3, 2] → total 7, falha',
      'Personagem de exemplo sofre 3 de dano (regra), hp 10 → 7',
    ],
    others: [],
    story: [],
    rolled: true,
  },
};

/** As condições não valem, e a regra tem um "senão". */
export const OTHERWISE: RuleTrialView = {
  ...ROLLS,
  knobs: [{ ...TURN_KNOB, value: 0 }],
  outcome: {
    ran: 'otherwise',
    conditions: [
      { text: 'O turno for 5 ou mais', found: 'está no turno 0', holds: false, inner: [] },
    ],
    changes: [TUNNEL],
    others: [],
    story: [],
    rolled: false,
  },
};

/** Uma regra sem condições: nada a ajustar. */
export const ALWAYS: RuleTrialView = {
  trigger: 'Quando o grupo for para A ponte de pedra',
  event: 'O grupo vai de Vila do Vale para A ponte de pedra.',
  problem: null,
  knobs: [],
  outcome: {
    ran: 'then',
    conditions: [],
    changes: ['Estresse de Personagem de exemplo: 0 → 1 (+1)'],
    others: [],
    story: [],
    rolled: false,
  },
};

/** Um gatilho que a campanha não deixa acontecer. */
export const IMPOSSIBLE: RuleTrialView = {
  trigger: 'Quando o grupo for para Cripta sob o vale',
  event: null,
  problem: 'Nenhum caminho leva a Cripta sob o vale.',
  knobs: [],
  outcome: null,
};

/** A campanha com uma regra que reage ao Estresse que "Medo da cripta" dá. */
export const CHAINED = {
  ...VALE,
  rules: [
    ...VALE.rules,
    {
      id: 'no-limite',
      name: 'No limite dos nervos',
      description: '',
      on: { event: 'resource_changed', resource: 'estresse', direction: 'up' },
      when: [
        {
          kind: 'resource_at_least',
          who: 'any_character',
          npc_id: null,
          resource: 'estresse',
          value: 3,
        },
      ],
      do: [{ effect: 'reveal_fact', fact_id: 'chave' }],
      otherwise: [],
      cycle_ack: null,
    },
  ],
} as Campaign;

/** A campanha com uma regra que pede um teste e tem um "senão", no lugar de "Medo da cripta". */
export const ROLLING = {
  ...VALE,
  rules: [
    ...VALE.rules.filter((rule) => rule.id !== 'medo-da-cripta'),
    {
      id: 'degraus-da-cripta',
      name: 'Degraus da cripta',
      description: '',
      on: { event: 'move', to_location_id: 'cripta', from_location_id: null },
      when: [{ kind: 'turn_at_least', turn: 5 }],
      do: [
        {
          effect: 'check',
          target: 'each_character',
          skill: 'lutar',
          difficulty: 'normal',
          on_pass: [],
          on_fail: [
            { effect: 'damage', target: 'actor', npc_id: null, amount: '1d4', source: 'regra' },
          ],
        },
      ],
      otherwise: [{ effect: 'reveal_fact', fact_id: 'tunel' }],
      cycle_ack: null,
    },
  ],
} as Campaign;
