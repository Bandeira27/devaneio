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
import { fieldValue } from '../field/field-value';

let nextId = 0;

/** Uma sugestão: o texto, o valor que ela dá e, se não se pode escolher, o motivo (e então `value` é `null`). */
export interface SuggestOption<T> {
  label: string;
  reason: string;
  value: T | null;
}

/**
 * Um campo em que se escreve e se escolhe entre sugestões, para o que nasce ou se liga ali mesmo: a linha nova do roteiro, um
 * item nas ligações. `suggest` diz o que oferecer para o que se escreveu; o que não se pode escolher aparece com o motivo.
 *
 * Teclado (`combobox` com lista): as setas andam pelas sugestões, Enter põe a escolhida, Esc (ou Backspace com o campo
 * vazio) desiste. As teclas não sobem para quem o usa. Toque: tocar na sugestão. Quem o abre põe o foco no campo.
 */
@Component({
  selector: 'dv-suggest',
  templateUrl: './suggest.html',
  styleUrl: './suggest.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DvSuggest<T> {
  /** O nome do campo para o leitor de tela ("Linha nova"). */
  readonly label = input.required<string>();
  readonly placeholder = input('escreva ou escolha…');
  /** O que dizer quando nada casa com o que se escreveu. */
  readonly nothing = input('Nada parecido.');
  readonly suggest = input.required<(query: string) => readonly SuggestOption<T>[]>();
  readonly picked = output<T>();
  /** Desistiu; `true` se foi pelo teclado (quem o abriu devolve o foco ao lugar). */
  readonly cancelled = output<boolean>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private pressing = false;
  private gone = false;
  protected readonly fieldValue = fieldValue;
  protected readonly id = `dv-suggest-${nextId++}`;
  protected readonly query = signal('');
  protected readonly options = computed(() => this.suggest()(this.query()));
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

  protected pick(option: SuggestOption<T> | undefined): void {
    if (option && option.value !== null) {
      this.picked.emit(option.value);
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
    event.stopPropagation(); // as teclas daqui não são as de quem o usa
  }
}
