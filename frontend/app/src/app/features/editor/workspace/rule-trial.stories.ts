import type { Meta, StoryObj } from '@storybook/angular-vite';
import type { Campaign, ValidationReport } from '@contract/api_responses';
import { REPORT_RULES, editorServer } from '../../../testing/demo-editor';
import type { FakeServer } from '../../../testing/fake-backend';
import { CELULAR, DESKTOP, pressing, screen } from '../../../testing/screen';
import {
  ALWAYS,
  CHAINED,
  CHAINS,
  FAILS,
  FIRES,
  IMPOSSIBLE,
  OTHERWISE,
  ROLLING,
  ROLLS,
} from '../../../testing/workspace/rule-trial';

/**
 * "Testar esta regra" (#172), embaixo do roteiro da regra. É a tela de verdade, ligada a um servidor de mentira que
 * responde sempre o mesmo: ajustar a situação não muda o resultado aqui, e nada é gravado.
 */
const meta: Meta = { title: 'Telas/Editor novo/Testar uma regra' };
export default meta;

const OPENED = pressing('dv-rule-trial summary');

function at(
  trial: FakeServer['ruleTrial'],
  size: typeof DESKTOP | typeof CELULAR,
  over: {
    campaign?: Campaign;
    position?: number;
    report?: ValidationReport;
    locked?: boolean;
  } = {},
): StoryObj {
  const { campaign = CHAINED, position = 2, report = REPORT_RULES, locked = false } = over;
  const server = editorServer({
    fullCampaigns: { 'sombra-do-vale': campaign },
    report,
    ...(trial === undefined ? {} : { ruleTrial: trial }),
    ...(locked
      ? {
          editorCampaigns: [
            { id: 'sombra-do-vale', title: campaign.title, writable: false, version: 'v1' },
          ],
        }
      : {}),
  });
  const url = `/c/sombra-do-vale/roteiro/regras/${position}`;
  return screen(server, { url }, 'dv-rule-trial', size, OPENED);
}

/** No começo da campanha a regra dispara: cada condição com o que foi achado, e o que muda. */
export const Dispara: StoryObj = at(FIRES, DESKTOP);
export const DisparaCelular: StoryObj = at(FIRES, CELULAR);

/** Com Bram caído e sem Estresse, nenhuma das duas condições vale. */
export const NaoDispara: StoryObj = at(FAILS, DESKTOP);
export const NaoDisparaCelular: StoryObj = at(FAILS, CELULAR);

/** O Estresse que a regra dá faz outra regra disparar, e a história anda: cada coisa à parte. */
export const EmCadeia: StoryObj = at(CHAINS, DESKTOP);
export const EmCadeiaCelular: StoryObj = at(CHAINS, CELULAR);

/** Uma regra que rola dados: o resultado fica parado até "Rolar de novo". */
export const ComDados: StoryObj = at(ROLLS, DESKTOP, { campaign: ROLLING });
export const ComDadosCelular: StoryObj = at(ROLLS, CELULAR, { campaign: ROLLING });

/** As condições não valem, mas a regra tem um "senão". */
export const RodaOSenao: StoryObj = at(OTHERWISE, DESKTOP, { campaign: ROLLING });
export const RodaOSenaoCelular: StoryObj = at(OTHERWISE, CELULAR, { campaign: ROLLING });

/** Uma regra sem condições: nada a ajustar. */
export const SemCondicoes: StoryObj = at(ALWAYS, DESKTOP, { position: 0 });
export const SemCondicoesCelular: StoryObj = at(ALWAYS, CELULAR, { position: 0 });

/** O evento do gatilho não tem como acontecer nesta campanha. */
export const EventoImpossivel: StoryObj = at(IMPOSSIBLE, DESKTOP);
export const EventoImpossivelCelular: StoryObj = at(IMPOSSIBLE, CELULAR);

/** À espera do servidor. */
export const Testando: StoryObj = at('slow', DESKTOP);
export const TestandoCelular: StoryObj = at('slow', CELULAR);

/** O servidor não respondeu. */
export const Falhou: StoryObj = at('error', DESKTOP);
export const FalhouCelular: StoryObj = at('error', CELULAR);

/** Numa campanha com mesas a regra só se lê, mas ainda se testa. */
export const SoLeitura: StoryObj = at(FIRES, DESKTOP, { locked: true });
export const SoLeituraCelular: StoryObj = at(FIRES, CELULAR, { locked: true });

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
export const CampanhaComErros: StoryObj = at(FIRES, DESKTOP, { report: broken });
export const CampanhaComErrosCelular: StoryObj = at(FIRES, CELULAR, { report: broken });
