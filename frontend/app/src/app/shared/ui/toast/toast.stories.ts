import { Component, inject } from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { story } from '../../../testing/story';
import { DvButton } from '../button/button';
import { DvToastRegion } from './toast-region';
import { Toasts } from './toasts';

@Component({
  selector: 'dv-toast-demo',
  imports: [DvButton],
  template: `
    <button dvButton type="button" (click)="plain()">Confirmar algo</button>
    <button dvButton type="button" (click)="undo()">Esquecer uma mesa</button>
  `,
})
class ToastDemo {
  private readonly toasts = inject(Toasts);

  protected plain(): void {
    this.toasts.show({
      message: 'Mesa restaurada. Ela voltou para a lista de mesas.',
      key: 'demo',
    });
  }

  protected undo(): void {
    this.toasts.show({
      message: 'Mesa “Mesa de Ana” esquecida neste navegador.',
      action: { label: 'Desfazer', run: () => this.plain() },
      key: 'demo',
    });
  }
}

const meta: Meta = { title: 'UI/Toast' };
export default meta;

export const ConfirmacaoEDesfazer: StoryObj = story(
  [DvToastRegion, ToastDemo],
  `<dv-toast-region />
   <p class="dv-note">Pausa com o ponteiro ou o foco; fica pelo menos 8 s. Erro nunca vira toast.</p>
   <dv-toast-demo />`,
);
