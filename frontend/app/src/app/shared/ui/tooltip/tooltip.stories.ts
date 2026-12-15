import type { Meta, StoryObj } from '@storybook/angular-vite';
import { story } from '../../../testing/story';
import { DvButton } from '../button/button';
import { DvIcon } from '../icon/icon';
import { DvTooltip } from './tooltip';

const meta: Meta = { title: 'Componentes/Feedback e estado/Tooltip' };
export default meta;

export const BotaoSoComIcone: StoryObj = story(
  [DvTooltip, DvButton, DvIcon],
  `<p class="dv-note">Pouse o ponteiro ou foque com Tab. No toque, o rótulo do botão é o aria-label.</p>
   <button dvButton dvTooltip aria-label="Fechar o painel" type="button"><dv-icon name="close" /></button>`,
);

export const TextoCortado: StoryObj = story(
  [DvTooltip],
  `<p style="width: 8rem; overflow: hidden; white-space: nowrap; text-overflow: ellipsis" dvTooltip="Um nome de mesa bem comprido que não cabe" dvTooltipIfClipped>Um nome de mesa bem comprido que não cabe</p>`,
);
