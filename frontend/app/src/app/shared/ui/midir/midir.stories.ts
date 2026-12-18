import type { Meta, StoryObj } from '@storybook/angular-vite';
import { story } from '../../../testing/story';
import { DvMidir } from './midir';

const meta: Meta = { title: 'Componentes/Estrutura/Midir' };
export default meta;

/** A ilustração no medalhão, com nome acessível (sozinha, sem texto ao lado que diga o que é). */
export const Ilustracao: StoryObj = story(
  [DvMidir],
  `<dv-midir label="Midir, o mascote do Devaneio" style="font-size: 16rem" />`,
);

/** O ícone sobre o disco, em três tamanhos, sobre o fundo escuro e sobre o claro: igual nos dois. */
export const Icone: StoryObj = story(
  [DvMidir],
  `<div style="display: flex; align-items: flex-end; gap: var(--dv-space-4)">
    <dv-midir variant="icon" label="Midir" style="font-size: 4rem" />
    <dv-midir variant="icon" label="Midir" style="font-size: 2rem" />
    <dv-midir variant="icon" label="Midir" style="font-size: 1rem" />
  </div>
  <div style="display: flex; align-items: flex-end; gap: var(--dv-space-4); padding: var(--dv-space-4); background: var(--dv-parchment)">
    <dv-midir variant="icon" label="Midir" style="font-size: 4rem" />
    <dv-midir variant="icon" label="Midir" style="font-size: 2rem" />
    <dv-midir variant="icon" label="Midir" style="font-size: 1rem" />
  </div>`,
);
