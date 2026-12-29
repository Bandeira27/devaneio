import type { Campaign } from '@contract/api_responses';
import { VALE } from '../campaign';

/** O que se ajusta antes de testar: só o que alguma das regras de demonstração consulta. */
export interface Situation {
  stress: number;
  /** O Estresse logo depois de subir, para a regra que reage a ele: nunca é o mínimo. */
  raised: number;
  bramDown: boolean;
  turn: number;
}

/** O começo da campanha, de onde todo teste parte. */
export const START: Situation = { stress: 0, raised: 1, bramDown: false, turn: 1 };

/** Um ajuste que a situação de uma regra mostra. */
export type Knob = keyof Situation;

/** Uma condição conferida; `found` é como a mesa estava, e `inner` são as de dentro de um grupo. */
export interface CheckedCondition {
  text: string;
  found: string;
  holds: boolean;
  inner?: readonly CheckedCondition[];
}

/** Outra regra que disparou na mesma ação, e o que ela mudou. */
export interface OtherRule {
  name: string;
  position: number;
  changes: readonly string[];
}

/** O que o teste de uma regra devolve. */
export interface Outcome {
  ran: 'then' | 'otherwise' | 'none';
  conditions: readonly CheckedCondition[];
  changes: readonly string[];
  others: readonly OtherRule[];
  /** Houve dado: rolar de novo pode dar outro resultado. */
  rolled: boolean;
}

/** Uma regra de demonstração: o evento já preenchido, os ajustes e a conta. */
export interface RuleDemo {
  event: string;
  knobs: readonly Knob[];
  run: (at: Situation, roll: number) => Outcome;
}

const MAX_STRESS = 6;
const TUNNEL = 'O fato "Existe um túnel sob a forja." é revelado.';
const KEY = 'O fato "A chave da cripta está atrás do balcão." é revelado.';

/** O Estresse do personagem de exemplo depois de ganhar 1, sem passar do máximo. */
function stressChange(stress: number): string {
  return stress < MAX_STRESS
    ? `Estresse do personagem de exemplo: de ${stress} para ${stress + 1}.`
    : `O Estresse já está no máximo (${MAX_STRESS}): nada muda.`;
}

function fear({ stress, bramDown }: Situation): Outcome {
  const tense = stress >= 3;
  const fires = tense || !bramDown;
  const gained = fires && stress < MAX_STRESS;
  return {
    ran: fires ? 'then' : 'none',
    conditions: [
      {
        text: 'Ao menos uma destas valer',
        found: '',
        holds: fires,
        inner: [
          {
            text: 'Algum personagem com Estresse de pelo menos 3',
            found: `está em ${stress}`,
            holds: tense,
          },
          {
            text: 'Bram não está caído',
            found: bramDown ? 'está caído' : 'está de pé',
            holds: !bramDown,
          },
        ],
      },
    ],
    changes: fires ? [stressChange(stress), TUNNEL] : [],
    others:
      gained && stress + 1 >= 3
        ? [
            {
              name: 'No limite dos nervos',
              position: 3,
              changes: [KEY],
            },
          ]
        : [],
    rolled: false,
  };
}

/** A regra que reage ao Estresse: a que aparece na cadeia de "Medo da cripta". */
function nerves({ raised }: Situation): Outcome {
  const holds = raised >= 3;
  return {
    ran: holds ? 'then' : 'none',
    conditions: [
      {
        text: 'Algum personagem com Estresse de pelo menos 3',
        found: `está em ${raised}`,
        holds,
      },
    ],
    changes: holds ? [KEY] : [],
    others: [],
    rolled: false,
  };
}

/** As rolagens do protótipo, em roda: o resultado do teste e o dano de quem falha. */
const ROLLS = [
  { check: 7, damage: 3 },
  { check: 15, damage: 0 },
  { check: 8, damage: 1 },
] as const;
const DIFFICULTY = 9;
const LIFE = 10;

function steps({ turn }: Situation, roll: number): Outcome {
  const late = turn >= 5;
  const { check, damage } = ROLLS[roll % ROLLS.length] ?? ROLLS[0];
  const passed = check >= DIFFICULTY;
  const tested = `O personagem de exemplo testa Lutar: ${check} contra ${DIFFICULTY}, ${passed ? 'passou' : 'falhou'}.`;
  return {
    ran: late ? 'then' : 'otherwise',
    conditions: [{ text: 'Turno 5 ou depois', found: `está no turno ${turn}`, holds: late }],
    changes: !late
      ? [TUNNEL]
      : passed
        ? [tested, 'Nada mais acontece.']
        : [tested, `Vida do personagem de exemplo: de ${LIFE} para ${LIFE - damage} (1d4).`],
    others: [],
    rolled: late,
  };
}

/** As regras que o protótipo sabe testar, pelo id. */
export const DEMOS: Readonly<Record<string, RuleDemo>> = {
  'ruinas-pesam': {
    event: 'o grupo for para A ponte de pedra',
    knobs: [],
    run: () => ({
      ran: 'then',
      conditions: [],
      changes: [stressChange(START.stress)],
      others: [],
      rolled: false,
    }),
  },
  'medo-da-cripta': {
    event: 'o grupo for para Cripta sob o vale',
    knobs: ['stress', 'bramDown'],
    run: fear,
  },
  'no-limite': {
    event: 'Estresse de alguém subir',
    knobs: ['raised'],
    run: nerves,
  },
  'degraus-da-cripta': {
    event: 'o grupo for para Cripta sob o vale',
    knobs: ['turn'],
    run: steps,
  },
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
