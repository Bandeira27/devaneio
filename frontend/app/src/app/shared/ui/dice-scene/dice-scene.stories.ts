import type { Meta, StoryObj } from '@storybook/angular-vite';
import { story } from '../../../testing/story';
import { DvDiceScene } from './dice-scene';

const meta: Meta = { title: 'Cenas e animações/Cena do dado' };
export default meta;

export const Pousado: StoryObj = story([DvDiceScene], `<dv-dice-scene [face]="17" />`);
export const Rolando: StoryObj = story([DvDiceScene], `<dv-dice-scene [face]="20" animate />`);
export const PousadoDoisD6: StoryObj = story([DvDiceScene], `<dv-dice-scene [faces]="[5, 3]" />`);
export const RolandoDoisD6: StoryObj = story(
  [DvDiceScene],
  `<dv-dice-scene [faces]="[6, 1]" animate />`,
);
