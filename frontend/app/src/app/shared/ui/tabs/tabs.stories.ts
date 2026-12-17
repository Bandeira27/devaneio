import type { Meta, StoryObj } from '@storybook/angular-vite';
import { story } from '../../../testing/story';
import { DvTabs } from './tabs';

const meta: Meta = { title: 'Componentes/Navegação/Tabs' };
export default meta;

const TABS = `[
  { id: 'live', label: 'Em jogo', count: 2 },
  { id: 'ended', label: 'Encerradas', count: 3 },
  { id: 'archived', label: 'Arquivadas', count: 1 }
]`;

/** A tab escolhida tem texto claro e um filete de bronze; as outras são neutras, com a contagem ao lado. */
export const Tres: StoryObj = story(
  [DvTabs],
  `<dv-tabs label="Mesas por situação" value="live" [tabs]="${TABS}">
    <p class="dv-note">O conteúdo da tab escolhida.</p>
  </dv-tabs>`,
);

/** Sem contagem: só os rótulos. */
export const SemContagem: StoryObj = story(
  [DvTabs],
  `<dv-tabs label="Seções" value="b" [tabs]="[{ id: 'a', label: 'Primeira' }, { id: 'b', label: 'Segunda' }]">
    <p class="dv-note">Conteúdo da segunda.</p>
  </dv-tabs>`,
);
