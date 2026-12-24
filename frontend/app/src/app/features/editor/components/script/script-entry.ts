import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import type { Piece } from '@shared/game/script';
import { suggest, type SuggestContext, type Suggestion } from '@shared/game/script-suggest';
import { fieldValue } from '@shared/ui/field/field-value';

let nextId = 0;

/**
 * A linha em branco do roteiro: digita-se e escolhe-se entre as sugestões, que já são a linha pronta. O que existe mas não
 * cabe ali aparece com o motivo e não se escolhe.
 *
 * Teclado (`combobox` com lista): as setas andam pelas sugestões, Enter põe a escolhida, Esc (ou Backspace com o campo
 * vazio) desiste. As teclas não sobem para o roteiro. Toque: tocar na sugestão. Quem abre a linha põe o foco no campo.
 */
@Component({
  selector: 'dv-script-entry',
  templateUrl: './script-entry.html',
  styleUrl: './script-entry.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScriptEntry {
  readonly context = input.required<SuggestContext>();
  readonly picked = output<Piece>();
  /** Desistiu; `true` se foi pelo teclado (o foco volta à linha de cima). */
  readonly cancelled = output<boolean>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private pressing = false;
  private gone = false;
  protected readonly fieldValue = fieldValue;
  protected readonly id = `dv-script-entry-${nextId++}`;
  protected readonly query = signal('');
  protected readonly options = computed(() => suggest(this.context(), this.query()));
  /** A sugestão que Enter escolhe: recomeça na primeira a cada letra. */
  protected readonly at = linkedSignal({ source: this.query, computation: () => 0 });

  constructor() {
    const down = (): void => {
      this.pressing = true;
    };
    const up = (): void => {
      this.pressing = false;
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', up, true);
    inject(DestroyRef).onDestroy(() => {
      this.gone = true;
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('pointerup', up, true);
      document.removeEventListener('pointercancel', up, true);
    });
  }

  protected pick(option: Suggestion | undefined): void {
    if (option?.piece) {
      this.picked.emit(option.piece);
    }
  }

  protected leave(): void {
    if (this.query() !== '') {
      return;
    }
    if (this.pressing) {
      // Saiu por um clique noutro lugar: fechar já tiraria o alvo de baixo do ponteiro, e o clique se perderia.
      document.addEventListener('pointerup', () => setTimeout(() => this.giveUp()), { once: true });
    } else {
      this.giveUp();
    }
  }

  private giveUp(): void {
    if (!this.gone) {
      this.cancelled.emit(false);
    }
  }

  protected key(event: KeyboardEvent): void {
    const count = this.options().length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (count > 0) {
        this.at.update((at) => (at + (event.key === 'ArrowDown' ? 1 : -1) + count) % count);
        const options = this.host.nativeElement.querySelectorAll('[role="option"]');
        options.item(this.at()).scrollIntoView({ block: 'nearest' });
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.pick(this.options()[this.at()]);
    } else if (event.key === 'Escape' || (event.key === 'Backspace' && this.query() === '')) {
      event.preventDefault();
      this.cancelled.emit(true);
    }
    event.stopPropagation(); // as teclas da linha em branco não são as do roteiro
  }
}
