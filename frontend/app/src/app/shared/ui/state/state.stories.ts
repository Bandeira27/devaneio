import type { Meta, StoryObj } from '@storybook/angular-vite';
import { story } from '../../../testing/story';
import { DvButton } from '../button/button';
import { DvState } from './state';

const meta: Meta = { title: 'Componentes/Feedback e estado/Estado da tela' };
export default meta;

export const Carregando: StoryObj = story(
  [DvState],
  `<dv-state kind="loading">Abrindo a mesa…</dv-state>`,
);
export const Abertura: StoryObj = story(
  [DvState],
  `<dv-state kind="loading" cover>Abrindo o seu personagem…</dv-state>`,
);
export const Vazio: StoryObj = story(
  [DvState],
  `<dv-state>Nada aconteceu ainda. A história começa quando alguém agir.</dv-state>`,
);
/** O vazio de uma tela ou seção: o baú aberto, o que é aquilo e o próximo passo. */
export const VazioComBau: StoryObj = story(
  [DvState, DvButton],
  `<dv-state chest>Nenhuma regra por aqui.<p dvStateHint class="dv-note">Uma regra faz o mundo reagir sozinho.</p><button dvStateAction dvButton="primary" type="button">Criar regra</button></dv-state>`,
);
export const Erro: StoryObj = story(
  [DvState, DvButton],
  `<dv-state kind="error">Não consegui abrir a mesa.<button dvStateAction dvButton type="button">Tentar de novo</button></dv-state>`,
);
export const Indisponivel: StoryObj = story(
  [DvState],
  `<dv-state kind="unavailable">O mestre de IA não está respondendo agora.</dv-state>`,
);
