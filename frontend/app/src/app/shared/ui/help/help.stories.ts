import type { Meta, StoryObj } from '@storybook/angular-vite';
import { pressing } from '../../../testing/screen';
import { story } from '../../../testing/story';
import { DvHelp } from './help';

/** Ajuda sob demanda: o que ensina fica atrás do "?", e a tela só mostra o que decide. */
const meta: Meta = { title: 'Componentes/Feedback e estado/Ajuda' };
export default meta;

const template = `<dv-help about="o roteiro"><p>Clique numa parte sublinhada para trocá-la.</p></dv-help>`;
export const Fechada: StoryObj = story([DvHelp], template);
const open = pressing('dv-help button');
export const Aberta: StoryObj = {
  ...story([DvHelp], template),
  play: ({ canvasElement }: { canvasElement: HTMLElement }) => open(canvasElement),
};
