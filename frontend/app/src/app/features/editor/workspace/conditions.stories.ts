import type { Meta, StoryObj } from '@storybook/angular-vite';
import type { RuleTrialView } from '@contract/api_responses';
import { REPORT_RULES, editorServer } from '../../../testing/demo-editor';
import { CELULAR, DESKTOP, filling, inOrder, pressing, screen } from '../../../testing/screen';
import { VALE } from '../../../testing/workspace/campaign';
import { conditionRoutes } from '../../../testing/workspace/conditions/conditions-page';
import type { NewLine } from '../../../testing/workspace/conditions/lines';

/**
 * Protótipo dos tipos novos de condição (#188): fato revelado, item carregado, NPC hostil, marco em qualquer ponto e atributo ou
 * recurso. Clique nas partes sublinhadas para trocar, ou em "+ condição" e escreva "hostil", "corda" ou o nome de um fato. Nada é
 * gravado, e o teste da regra responde sempre o mesmo.
 */
const meta: Meta = { title: 'Telas/Editor novo/Condições novas' };
export default meta;

type Size = typeof DESKTOP | typeof CELULAR;
type Play = (canvas: HTMLElement) => Promise<void>;

const LINES: NewLine[] = [
  { kind: 'fact', fact: 'tunel', not: true },
  { kind: 'item', who: 'any', item: 'Corda' },
  { kind: 'hostile', npc: 'bram', not: false },
  { kind: 'beat', beat: 'ultima-vela', state: 'active', not: false },
  { kind: 'stat', who: 'every', stat: 'FOR', bound: 'least', value: '3' },
];

const choice = (id: string, label: string, value: string, options: [string, string][]) => ({
  id,
  label,
  value,
  min: null,
  max: null,
  options: options.map(([key, text]) => ({ value: key, label: text })),
});
const NO_YES = (no: string, yes: string): [string, string][] => [
  ['no', no],
  ['yes', yes],
];

/** O teste com os cinco tipos: o ajuste de cada um e o que foi achado. */
const TRIAL: RuleTrialView = {
  trigger: 'Quando o grupo for para A ponte de pedra',
  event: 'O grupo vai de Vila do Vale para A ponte de pedra.',
  problem: null,
  knobs: [
    choice('fact:tunel', 'Fato: Existe um túnel sob a forja.', 'no', NO_YES('Oculto', 'Revelado')),
    choice('item:Corda', 'Corda', 'yes', NO_YES('Ninguém carrega', 'O personagem carrega')),
    choice('hostile:bram', 'Humor de Bram', 'no', NO_YES('Não hostil', 'Hostil')),
    choice('beat:ultima-vela', 'Marco: A última vela', 'active', [
      ['pending', 'Não começou'],
      ['active', 'Em andamento'],
      ['done', 'Concluído'],
      ['failed', 'Falhou'],
    ]),
    {
      id: 'attribute:FOR',
      label: 'Força do personagem',
      value: 2,
      min: 1,
      max: 5,
      options: [],
    },
  ],
  outcome: {
    ran: 'none',
    conditions: [
      {
        text: 'O fato «Existe um túnel sob a forja.» ainda não tiver sido revelado',
        found: 'está oculto',
        holds: true,
        inner: [],
      },
      {
        text: 'Algum personagem carregar Corda',
        found: 'alguém carrega',
        holds: true,
        inner: [],
      },
      { text: 'Bram estiver hostil', found: 'não está hostil', holds: false, inner: [] },
      {
        text: 'O marco «A última vela» estiver em andamento',
        found: 'está em andamento',
        holds: true,
        inner: [],
      },
      {
        text: 'Todos os personagens tiverem Força de pelo menos 3',
        found: 'está em 2',
        holds: false,
        inner: [],
      },
    ],
    changes: [],
    others: [],
    story: [],
    rolled: false,
  },
};

function at(lines: NewLine[], size: Size, play?: Play): StoryObj {
  const server = editorServer({
    fullCampaigns: { 'sombra-do-vale': VALE },
    report: REPORT_RULES,
    ruleTrial: TRIAL,
  });
  const url = '/c/sombra-do-vale/roteiro/regras/0';
  return screen(
    server,
    { url, routes: conditionRoutes(lines) },
    'dv-demo-conditions-page h2',
    size,
    play,
  );
}

/** Os cinco tipos novos numa regra. */
export const Roteiro: StoryObj = at(LINES, DESKTOP);
export const RoteiroCelular: StoryObj = at(LINES, CELULAR);

/** O marco: a mesma linha de hoje, agora com os três pontos e o "não" de cada um. */
const beat = pressing('[aria-label^="Em que ponto"]');
export const PontosDoMarco: StoryObj = at(LINES, DESKTOP, beat);
export const PontosDoMarcoCelular: StoryObj = at(LINES, CELULAR, beat);

/** Os itens do kit inicial da campanha e os do sistema, cada um com a origem. */
const items = pressing('[aria-label^="Item"]');
export const Itens: StoryObj = at(LINES, DESKTOP, items);
export const ItensCelular: StoryObj = at(LINES, CELULAR, items);

/** Atributos e recursos na mesma lista. */
const stats = pressing('[aria-label^="Recurso ou atributo"]');
export const Atributos: StoryObj = at(LINES, DESKTOP, stats);
export const AtributosCelular: StoryObj = at(LINES, CELULAR, stats);

/** Um atributo de NPC não vale: a linha diz por quê. */
const OF_NPC: NewLine[] = [
  { kind: 'stat', who: 'npc:bram', stat: 'FOR', bound: 'least', value: '3' },
];
export const AtributoDeNpc: StoryObj = at(OF_NPC, DESKTOP);
export const AtributoDeNpcCelular: StoryObj = at(OF_NPC, CELULAR);

/** Escrevendo uma condição: "hostil" já sugere cada NPC. */
const typing = inOrder(pressing('[data-add]'), filling('dv-suggest input', 'hostil'));
export const Escrevendo: StoryObj = at([], DESKTOP, typing);
export const EscrevendoCelular: StoryObj = at([], CELULAR, typing);

/** "Testar esta regra" com um ajuste para cada tipo novo. */
const trial = pressing('dv-rule-trial summary');
export const Testando: StoryObj = at(LINES, DESKTOP, trial);
export const TestandoCelular: StoryObj = at(LINES, CELULAR, trial);
