import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  effect,
  inject,
} from '@angular/core';
import { DvButton } from '../button/button';
import { DvIcon } from '../icon/icon';
import { focusElement, isFocusFree } from '../focus';
import { DvTooltip } from '../tooltip/tooltip';
import { Toasts, type ToastItem } from './toasts';

/**
 * A região dos toasts (`Toasts`), uma só, no fim da página (no shell): cola no pé da tela ao rolar e não cobre o
 * título nem as ações do alto. **Limite:** numa tela com barra fixa no pé (o dock de ações da mesa, a barra de gravar
 * do editor) ela ficaria por baixo; antes de usar o toast numa delas, a região precisa de um afastamento. Região viva educada (`role="status"`): o texto novo é anunciado sem
 * interromper. Cada toast tem o texto, no máximo uma ação (botão) e um dispensar; pausa com o ponteiro ou o foco (de teclado) sobre
 * ele, e `Esc` o dispensa. Se o foco estava no toast que fechou e não foi para outro lugar, vai ao `h1` da tela. Entra e
 * sai com `dv-enter` e `dv-leave` (só opacidade e deslocamento; com movimento reduzido, na hora).
 */
@Component({
  selector: 'dv-toast-region',
  imports: [DvButton, DvIcon, DvTooltip],
  host: { '(keydown.escape)': 'dismissFocused($event)', '(keydown)': 'keyPressed($event)' },
  templateUrl: './toast-region.html',
  styleUrl: './toast-region.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DvToastRegion {
  protected readonly toasts = inject(Toasts);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  /** O toast onde está o foco (para devolvê-lo se ele sumir sozinho) e se o foco foi levado por nós. */
  private focusedId: number | null = null;
  private programmatic = false;
  /** Os toasts com o ponteiro ou o foco (de teclado) em cima: o tempo só volta a correr quando não há nenhum dos dois. */
  private readonly hovered = new Set<number>();
  private readonly focusHeld = new Set<number>();

  constructor() {
    effect(() => {
      const ids = this.toasts.items().map((item) => item.id);
      if (this.focusedId !== null && !ids.includes(this.focusedId)) {
        this.focusedId = null;
        this.returnFocus();
      }
    });
    effect(() => {
      const wanted = this.toasts.items().find((item) => item.focus);
      if (wanted !== undefined) {
        afterNextRender(
          () => {
            this.programmatic = true; // o foco levado por nós não pausa o tempo: quem não mexe não prende o toast
            this.host
              .querySelector<HTMLElement>(`[data-toast-id="${wanted.id}"] .toast__action`)
              ?.focus();
            this.programmatic = false;
            this.toasts.consumeFocus(wanted.id);
          },
          { injector: this.injector },
        );
      }
    });
  }

  /** O foco entrou no toast: guarda onde está e pausa o tempo (menos quando fomos nós que o levamos). */
  protected focusIn(toast: ToastItem): void {
    this.focusedId = toast.id;
    if (!this.programmatic) {
      this.focusHeld.add(toast.id);
      this.sync(toast.id);
    }
  }

  /** O foco saiu do toast. */
  protected focusOut(toast: ToastItem): void {
    if (this.focusedId === toast.id) {
      this.focusedId = null;
    }
    this.focusHeld.delete(toast.id);
    this.sync(toast.id);
  }

  /** O ponteiro entrou (`true`) ou saiu (`false`) do toast. */
  protected pointer(toast: ToastItem, over: boolean): void {
    if (over) {
      this.hovered.add(toast.id);
    } else {
      this.hovered.delete(toast.id);
    }
    this.sync(toast.id);
  }

  /** Pausa o tempo se há ponteiro ou foco em cima do toast; senão deixa correr. */
  private sync(id: number): void {
    if (this.hovered.has(id) || this.focusHeld.has(id)) {
      this.toasts.hold(id);
    } else {
      this.toasts.release(id);
    }
  }

  protected act(toast: ToastItem): void {
    this.leave(toast, () => this.toasts.runAction(toast.id));
  }

  /** Qualquer tecla dentro de um toast é a pessoa usando-o: o tempo para até o foco sair dele. */
  protected keyPressed(event: KeyboardEvent): void {
    const id = (event.target as HTMLElement)
      .closest('[data-toast-id]')
      ?.getAttribute('data-toast-id');
    if (id !== null && id !== undefined && event.key !== 'Escape') {
      this.focusHeld.add(Number(id));
      this.sync(Number(id));
    }
  }

  /** `Esc` com o foco dentro de um toast o dispensa. */
  protected dismissFocused(event: Event): void {
    const id = (event.target as HTMLElement)
      .closest('[data-toast-id]')
      ?.getAttribute('data-toast-id');
    const toast = this.toasts.items().find((item) => String(item.id) === id);
    if (toast !== undefined) {
      this.dismiss(toast);
    }
  }

  protected dismiss(toast: ToastItem): void {
    this.leave(toast, () => this.toasts.close(toast.id, 'dismissed'));
  }

  /** Fecha o toast e, se o foco estava nele e ficou solto, devolve-o ao título da tela. */
  private leave(toast: ToastItem, close: () => void): void {
    const element = this.host.querySelector(`[data-toast-id="${toast.id}"]`);
    const hadFocus = element?.contains(document.activeElement) ?? false;
    this.focusedId = null;
    close();
    if (hadFocus) {
      this.returnFocus();
    }
  }

  /** Depois de renderizar, se o foco ficou solto, leva-o ao `h1` da tela. */
  private returnFocus(): void {
    afterNextRender(
      () => {
        const heading = document.querySelector<HTMLElement>('h1');
        if (heading !== null && isFocusFree()) {
          focusElement(heading);
        }
      },
      { injector: this.injector },
    );
  }
}
