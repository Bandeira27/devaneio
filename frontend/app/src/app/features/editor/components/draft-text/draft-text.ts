import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  effect,
  inject,
  untracked,
} from '@angular/core';
import { DvButton } from '@shared/ui/button/button';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvNotice } from '@shared/ui/notice/notice';
import { focusElement } from '@shared/ui/focus';
import { DvState } from '@shared/ui/state/state';
import { EditorDraft, IDEA_MAX } from '../../editor-draft';

/**
 * A tela "Gerar com a IA": o autor cola a história ou uma ideia, o aviso diz para onde o texto vai, e o mestre de IA
 * monta um rascunho que abre no roteiro. Enquanto o modelo trabalha o texto fica travado e à vista, com "Cancelar";
 * se a geração falha (ou o resultado não passa na validação), o erro vem em português e o texto continua.
 */
@Component({
  selector: 'dv-draft-text',
  imports: [DvButton, DvField, DvIcon, DvInput, DvNotice, DvState],
  templateUrl: './draft-text.html',
  styleUrl: './draft-text.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DraftText {
  protected readonly draft = inject(EditorDraft);
  protected readonly fieldValue = fieldValue;
  protected readonly max = IDEA_MAX;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private generating = false;

  constructor() {
    // Foco: ao entrar na tela, no campo (quem chega aqui vai colar o texto); ao começar a gerar, no "Cancelar" (o botão
    // que estava em foco é trocado); ao cancelar ou falhar, de volta no campo, com o texto e o erro à vista.
    afterNextRender(() => this.focus('textarea'));
    effect(() => {
      const generating = this.draft.generating();
      const before = untracked(() => this.generating);
      this.generating = generating;
      if (generating !== before) {
        afterNextRender(() => this.focus(generating ? '[data-draft-cancel]' : 'textarea'), {
          injector: this.injector,
        });
      }
    });
  }

  private focus(selector: string): void {
    const target = this.host.nativeElement.querySelector<HTMLElement>(selector);
    if (target !== null) {
      focusElement(target);
    }
  }
}
