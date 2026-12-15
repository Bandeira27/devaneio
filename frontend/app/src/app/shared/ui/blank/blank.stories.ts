import type { Meta, StoryObj } from '@storybook/angular-vite';
import { story } from '../../../testing/story';
import { DvBlank } from './blank';
import { DvBlankField } from './blank-field';

const meta: Meta = { title: 'Componentes/Feedback e estado/Lacuna' };
export default meta;

const WHO = `[
  { value: 'actor', label: 'essa pessoa', hint: 'Quem o evento afetou' },
  { value: 'each', label: 'cada personagem' },
  { value: 'npcs', label: 'cada NPC do local' }
]`;

export const NaFrase: StoryObj = story(
  [DvBlank, DvBlankField],
  `<p class="dv-lede">Quando o grupo for para
    <dv-blank label="Lugar" value="ruinas" [options]="[{ value: 'ruinas', label: 'Ruínas do Templo' }, { value: 'vila', label: 'Vila de Pedra Alta' }]" />,
    <dv-blank label="Quem" value="each" [options]="${WHO}" /> perde
    <dv-blank-field label="Quanto" value="1" /> de
    <dv-blank label="Recurso" [options]="[{ value: 'ESTRESSE', label: 'Estresse' }]" placeholder="qual recurso" />.</p>`,
);

export const Desabilitada: StoryObj = story(
  [DvBlank],
  `<p class="dv-lede">Ao fim de cada turno,
    <dv-blank label="Quem" value="actor" invalid="este gatilho não afeta ninguém" [options]="[
      { value: 'actor', label: 'essa pessoa', disabled: true, hint: 'Este gatilho não afeta ninguém' },
      { value: 'each', label: 'cada personagem' }
    ]" /> sofre 1 de dano.</p>`,
);

export const ContaQueNaoVale: StoryObj = story(
  [DvBlankField],
  `<p class="dv-lede">cada personagem sofre
    <dv-blank-field label="Quanto" [wide]="true" value="FOR + XYZ" invalid="“XYZ” não é atributo nem recurso" /> de dano.</p>`,
);
