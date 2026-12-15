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
    });
  }

  protected undo(): void {
    this.toasts.show({
      message: 'Mesa “Mesa de Ana” esquecida neste navegador.',
      action: { label: 'Desfazer', run: () => this.plain() },
    });
  }
}

const meta: Meta = { title: 'Componentes/Feedback e estado/Toast' };
export default meta;

export const ConfirmacaoEDesfazer: StoryObj = story(
  [DvToastRegion, ToastDemo],
  `<dv-toast-region />
   <p class="dv-note">Um por vez, no canto direito; pausa com o ponteiro ou o foco; fica 5 s (8 s com Desfazer). Erro nunca vira toast.</p>
   <dv-toast-demo />`,
);
