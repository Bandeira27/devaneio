import type { Meta, StoryObj } from '@storybook/angular-vite';
import type { Campaign, ValidationReport } from '@contract/api_responses';
import { REPORT_RULES, editorServer } from '../../../testing/demo-editor';
import { CELULAR, DESKTOP, screen } from '../../../testing/screen';
import { ruleTestRoutes, type RuleTestSetup } from '../../../testing/workspace/rule-test/rule-page';
import { CHAINED, ROLLING } from '../../../testing/workspace/rule-test/simulate';

/**
 * Protótipo de "Testar esta regra" (#172), embaixo do roteiro da regra. Ajuste a situação e o resultado muda na hora. As
 * contas são de demonstração: mudar o roteiro não muda o resultado, e nada é gravado.
 */
const meta: Meta = { title: 'Telas/Editor novo/Testar uma regra' };
export default meta;

/** A regra na posição dada, com o teste já no estado que a story mostra. */
function at(
  campaign: Campaign,
  position: number,
  setup: RuleTestSetup,
  globals: typeof DESKTOP | typeof CELULAR,
  report: ValidationReport = REPORT_RULES,
): StoryObj {
  return screen(
    editorServer({ fullCampaigns: { 'sombra-do-vale': campaign }, report }),
    {
      url: `/c/sombra-do-vale/roteiro/regras/${position}`,
      routes: ruleTestRoutes({ ...setup, position }),
    },
    'dv-demo-rule-test',
    globals,
  );
}

/** Em repouso: uma parte fechada embaixo do roteiro. */
const closed: RuleTestSetup = { open: false };
export const Fechado: StoryObj = at(CHAINED, 2, closed, DESKTOP);
export const FechadoCelular: StoryObj = at(CHAINED, 2, closed, CELULAR);

/** No começo da campanha a regra dispara: cada condição com o que foi achado, e o que muda. */
export const Dispara: StoryObj = at(CHAINED, 2, {}, DESKTOP);
export const DisparaCelular: StoryObj = at(CHAINED, 2, {}, CELULAR);

/** Com Bram caído e sem Estresse, nenhuma das duas condições vale. */
const failing: RuleTestSetup = { adjusted: { bramDown: true } };
export const NaoDispara: StoryObj = at(CHAINED, 2, failing, DESKTOP);
export const NaoDisparaCelular: StoryObj = at(CHAINED, 2, failing, CELULAR);

/** O Estresse que a regra dá faz outra regra disparar: ela aparece à parte, com o link. */
const chain: RuleTestSetup = { adjusted: { stress: 2 } };
export const EmCadeia: StoryObj = at(CHAINED, 2, chain, DESKTOP);
export const EmCadeiaCelular: StoryObj = at(CHAINED, 2, chain, CELULAR);

/** Uma regra que rola dados: o resultado fica parado até "Rolar de novo". */
const rolling: RuleTestSetup = { adjusted: { turn: 5 } };
export const ComDados: StoryObj = at(ROLLING, 2, rolling, DESKTOP);
export const ComDadosCelular: StoryObj = at(ROLLING, 2, rolling, CELULAR);

/** As condições não valem, mas a regra tem um "senão". */
export const RodaOSenao: StoryObj = at(ROLLING, 2, {}, DESKTOP);
export const RodaOSenaoCelular: StoryObj = at(ROLLING, 2, {}, CELULAR);

/** Uma regra sem condições: nada a ajustar. */
export const SemCondicoes: StoryObj = at(CHAINED, 0, {}, DESKTOP);
export const SemCondicoesCelular: StoryObj = at(CHAINED, 0, {}, CELULAR);

/** À espera do servidor. */
export const Testando: StoryObj = at(CHAINED, 2, { phase: 'loading' }, DESKTOP);
export const TestandoCelular: StoryObj = at(CHAINED, 2, { phase: 'loading' }, CELULAR);

/** O servidor não respondeu: a situação continua como estava. */
export const Falhou: StoryObj = at(CHAINED, 2, { phase: 'error' }, DESKTOP);
export const FalhouCelular: StoryObj = at(CHAINED, 2, { phase: 'error' }, CELULAR);

const broken: ValidationReport = {
  ...REPORT_RULES,
  ok: false,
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
};
/** Com erros na campanha não há o que testar: o motor só roda uma campanha válida. */
export const CampanhaComErros: StoryObj = at(CHAINED, 2, {}, DESKTOP, broken);
export const CampanhaComErrosCelular: StoryObj = at(CHAINED, 2, {}, CELULAR, broken);
