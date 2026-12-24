import type { Meta, StoryObj } from '@storybook/angular-vite';
import { story } from '../../../testing/story';
import { DvField } from '../field/field';
import { DvInput } from '../field/input';
import { DvDisclosure } from './disclosure';

const meta: Meta = { title: 'Componentes/Estrutura/Detalhe' };
export default meta;

export const Fechado: StoryObj = story(
  [DvDisclosure],
  `<dv-disclosure label="Como foi resolvido"><p>Mira testa Lutar contra Normal: 2d6 [3, 4], total 10.</p></dv-disclosure>`,
);

export const Aberto: StoryObj = story(
  [DvDisclosure],
  `<dv-disclosure label="Como foi resolvido" [open]="true"><p>Mira testa Lutar contra Normal: 2d6 [3, 4], total 10.</p></dv-disclosure>`,
);

/** Num formulário, com o que há dentro dito enquanto está fechado; o conteúdo não encosta na borda. */
export const NumFormulario: StoryObj = story(
  [DvDisclosure, DvField, DvInput],
  `<dv-field label="Nome"><input dvInput value="Medo da cripta" /></dv-field>
  <dv-disclosure label="Mais opções" detail="para que serve, identificador"><dv-field label="Para que serve"><textarea dvInput rows="2"></textarea></dv-field></dv-disclosure>
  <dv-disclosure label="Conversa" [open]="true"><dv-field label="Voz"><textarea dvInput rows="2"></textarea></dv-field></dv-disclosure>`,
);
