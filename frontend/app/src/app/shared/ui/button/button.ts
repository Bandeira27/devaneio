import { booleanAttribute, DestroyRef, Directive, ElementRef, inject, input } from '@angular/core';
import { BUTTON_MIN_VISIBLE_MS, PENDING_SHOW_AFTER_MS, pendingGate } from '../pending-gate';

/** O visual de um botão: destaque, discreto ou de perigo (o que remove ou descarta). */
export type ButtonVariant = 'primary' | 'ghost' | 'danger';

/** O tamanho de um botão: o padrão ou o compacto (ação secundária dentro de aviso, lista ou painel). */
export type ButtonSize = 'md' | 'sm';

/**
 * Botão do Devaneio sobre o `<button>` ou `<a>` nativo (a semântica e o teclado ficam do navegador).
 * `<button dvButton="primary">`; sem valor é o botão discreto; `dvButton="danger"` é para o que remove ou descarta (contorno e texto na cor de erro, sem preenchimento: o perigo chama a atenção sem competir com a ação principal). O visual está em `styles/primitives.css`.
 *
 * Estados: `disabled` nativo para o que não existe agora; **`dvBlocked`** para o que está bloqueado por um motivo
 * (`aria-disabled`, o foco não se perde: ligue o motivo com `aria-describedby`); **`dvLoading`** durante um envio
 * (`aria-busy`, o botão fica bloqueado na hora; o ponto que pulsa só aparece depois de 300 ms de espera e fica ao menos 600 ms, para uma ação rápida não piscar). **`dvSize="sm"`** é o compacto, para ação secundária dentro de aviso, lista ou painel; com ponteiro preciso o padrão também encolhe, e em toque o alvo continua grande. Bloqueado e em envio não deixam o clique passar.
 */
@Directive({
  selector: '[dvButton]',
  host: {
    class: 'dv-button',
    '[class.dv-button--primary]': "variant() === 'primary'",
    '[class.dv-button--danger]': "variant() === 'danger'",
    '[class.dv-button--sm]': "dvSize() === 'sm'",
    '[class.dv-button--loading]': 'pendingDot()',
    '[attr.aria-busy]': "dvLoading() ? 'true' : null",
    '[attr.aria-disabled]': "dvBlocked() || dvLoading() ? 'true' : null",
  },
})
export class DvButton {
  readonly variant = input<ButtonVariant, ButtonVariant | ''>('ghost', {
    alias: 'dvButton',
    transform: (value) => value || 'ghost',
  });
  readonly dvSize = input<ButtonSize>('md');
  /** Bloqueado por um motivo que o usuário pode ler; o botão continua focável. */
  readonly dvBlocked = input(false, { transform: booleanAttribute });
  /** Enviando: bloqueia e mostra o ponto de pendência. */
  readonly dvLoading = input(false, { transform: booleanAttribute });
  /** O ponto de pendência: só depois de 300 ms de espera, e ao menos 600 ms à vista; o bloqueio não espera por ele. */
  protected readonly pendingDot = pendingGate(this.dvLoading, {
    showAfterMs: PENDING_SHOW_AFTER_MS,
    minVisibleMs: BUTTON_MIN_VISIBLE_MS,
  });

  constructor() {
    // Na fase de captura, para valer antes dos `(click)` do próprio elemento (o do template roda antes do da diretiva).
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const guard = (event: Event): void => {
      if (this.dvBlocked() || this.dvLoading()) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    element.addEventListener('click', guard, true);
    inject(DestroyRef).onDestroy(() => element.removeEventListener('click', guard, true));
  }
}
