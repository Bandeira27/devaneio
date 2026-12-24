import type { Meta, StoryObj } from '@storybook/angular-vite';
import type { ValidationReport } from '@contract/api_responses';
import { REPORT_RULES, editorServer } from '../../../testing/demo-editor';
import {
  CELULAR,
  DESKTOP,
  NOTEBOOK,
  filling,
  inOrder,
  pressing,
  screen,
} from '../../../testing/screen';
import { VALE } from '../../../testing/workspace/campaign';
import { desk } from '../../../testing/workspace/frame';

/**
 * A Lógica do editor (#170): regras e ações como roteiro, em linhas com recuo que se leem como código. Clique nas partes
 * sublinhadas para trocar, ou no número da linha para escrever embaixo, mover e apagar. É a tela de verdade, ligada a um
 * servidor de mentira; nada é gravado. Recurso, campo da ficha e kit ainda são o protótipo (#176).
 */
const meta: Meta = { title: 'Telas/Editor novo/Lógica' };
export default meta;

const BASE = '/c/sombra-do-vale/roteiro';
const at = (path: string) => ({ url: `${BASE}/${path}` });
const REPORT: ValidationReport = {
  ...REPORT_RULES,
  rules: [
    ...(REPORT_RULES.rules ?? []),
    {
      id: 'medo-da-cripta',
      name: 'Medo da cripta',
      origin: 'campaign',
      phrase:
        'Quando o grupo for para Cripta sob o vale, se algum personagem tiver Estresse de pelo menos 3 ou Bram não estiver caído, cada personagem ganha 1 de Estresse e o fato "Existe um túnel sob a forja." é revelado.',
    },
  ],
  actions: [
    {
      id: 'benzer',
      name: 'Benzer',
      origin: 'campaign',
      phrase:
        'Benzer (alvo: um personagem): testa Lutar (Normal); se passar, o alvo escolhido recupera 1d4 de vida; se falhar, quem usa ganha 1 de Estresse.',
    },
  ],
};
const server = editorServer({ fullCampaigns: { 'sombra-do-vale': VALE }, report: REPORT });
const LINES = 'dv-script';

/** Uma regra com um grupo "ao menos uma destas" e dois efeitos. */
export const Roteiro: StoryObj = screen(server, at('regras/2'), LINES, DESKTOP);
export const RoteiroNotebook: StoryObj = screen(server, at('regras/2'), LINES, NOTEBOOK);
export const RoteiroCelular: StoryObj = screen(server, at('regras/2'), LINES, CELULAR);

/** A regra mais curta: um evento, nenhuma condição e um efeito. */
export const RegraCurta: StoryObj = screen(server, at('regras/0'), LINES, DESKTOP);
export const RegraCurtaCelular: StoryObj = screen(server, at('regras/0'), LINES, CELULAR);

/** Escrevendo uma linha: "dano 1d4" já vira a linha pronta, e o que não cabe ali diz onde mora. */
const typing = inOrder(
  pressing('[data-key="do.1"] [data-handle]'),
  pressing('[data-key="do.1"] [role="group"] button'),
  filling('dv-script-entry input', 'dano 1d4'),
);
export const Escrevendo: StoryObj = screen(server, at('regras/2'), LINES, DESKTOP, typing);
export const EscrevendoCelular: StoryObj = screen(server, at('regras/2'), LINES, CELULAR, typing);

/** Uma linha escolhida pelo número: escrever embaixo, mover e apagar, em botões. */
const chosen = pressing('[data-key="do.0"] [data-handle]');
export const LinhaEscolhida: StoryObj = screen(server, at('regras/2'), LINES, DESKTOP, chosen);
export const LinhaEscolhidaCelular: StoryObj = screen(
  server,
  at('regras/2'),
  LINES,
  CELULAR,
  chosen,
);

/** Uma ação com teste: "se passar" e "se falhar" são só mais recuo, como um laço seria. */
export const AcaoComTeste: StoryObj = screen(server, at('acoes/0'), LINES, DESKTOP);
export const AcaoComTesteCelular: StoryObj = screen(server, at('acoes/0'), LINES, CELULAR);

/** As ações da campanha, com quem usa cada uma e a frase dela. */
export const Acoes: StoryObj = screen(server, at('acoes'), '#acoes-titulo', DESKTOP);
export const AcoesCelular: StoryObj = screen(server, at('acoes'), '#acoes-titulo', CELULAR);

const broken = editorServer({
  fullCampaigns: { 'sombra-do-vale': VALE },
  report: {
    ...REPORT,
    ok: false,
    cycles: [{ rules: ['medo-da-cripta'], confirmed: false }],
    errors: [
      {
        path: 'rules.2.do.0',
        message: "regra 'medo-da-cripta' (campanha), efeito 1: fórmula usa 'XYZ', que não existe",
        kind: 'general',
        rules: [],
        detail: "fórmula usa 'XYZ', que não existe",
        about: [],
      },
    ],
  },
});
/** Um erro escrito na linha dele, e um ciclo que pede a confirmação com o motivo. */
export const RegraComErro: StoryObj = screen(broken, at('regras/2'), LINES, DESKTOP);
export const RegraComErroCelular: StoryObj = screen(broken, at('regras/2'), LINES, CELULAR);

const locked = editorServer({
  fullCampaigns: { 'sombra-do-vale': VALE },
  report: REPORT,
  editorCampaigns: [{ id: 'sombra-do-vale', title: 'A Sombra do Vale', writable: false }],
});
/** Campanha com mesas: o roteiro só se lê. */
export const SoLeitura: StoryObj = screen(locked, at('regras/2'), LINES, DESKTOP);
export const SoLeituraCelular: StoryObj = screen(locked, at('regras/2'), LINES, CELULAR);

/** Um recurso inteiro: os números, quem o vê, como fica, quem o muda, quem depende dele e os NPCs com outro valor. */
export const Recurso: StoryObj = desk('part="logica" open="resource:estresse"', DESKTOP);
export const RecursoNotebook: StoryObj = desk('part="logica" open="resource:estresse"', NOTEBOOK);
export const RecursoCelular: StoryObj = desk('part="logica" open="resource:estresse"', CELULAR);

/** Um campo da ficha, com a prévia do que o jogador preenche. */
export const CampoDaFicha: StoryObj = desk('part="logica" open="sheet:postura"', DESKTOP);
export const CampoDaFichaCelular: StoryObj = desk('part="logica" open="sheet:postura"', CELULAR);

/** O kit com que todo personagem nasce, junto da Ficha no índice. */
export const KitInicial: StoryObj = desk('part="logica" open="kit:kit"', DESKTOP);
export const KitInicialCelular: StoryObj = desk('part="logica" open="kit:kit"', CELULAR);
