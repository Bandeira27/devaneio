import { ChangeDetectionStrategy, Component } from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { filling } from '../../../testing/screen';
import { story } from '../../../testing/story';
import { DvSuggest, type SuggestOption } from './suggest';

const NAMES = ['Bram', 'Bento, o coveiro', 'Marta'];

@Component({
  selector: 'dv-demo-suggest',
  imports: [DvSuggest],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<dv-suggest label="Ligar NPC" [suggest]="suggest" />`,
})
class DemoSuggest {
  protected readonly suggest = (query: string): SuggestOption<string>[] => [
    ...NAMES.filter((n) => n.toLowerCase().includes(query.toLowerCase())).map((n) => ({
      label: n,
      reason: '',
      value: n,
    })),
    { label: 'Dar dano', reason: 'É um efeito: vai no “então”', value: null },
  ];
}

/** Escrever e escolher no mesmo campo: a linha nova do roteiro, um item nas ligações. */
const meta: Meta = { title: 'Componentes/Formulário/Sugestão' };
export default meta;

export const Aberta: StoryObj = story([DemoSuggest], `<dv-demo-suggest />`);
const type = filling('dv-suggest input', 'b');
export const Escrevendo: StoryObj = {
  ...Aberta,
  play: ({ canvasElement }: { canvasElement: HTMLElement }) => type(canvasElement),
};
