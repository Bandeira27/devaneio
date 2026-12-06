import { DestroyRef, effect, inject, signal, untracked, type Signal } from '@angular/core';

/** Quanto uma espera demora para o indicador aparecer (ms): antes disso a ação rápida passa sem lampejo. */
export const PENDING_SHOW_AFTER_MS = 300;
/** Quanto o indicador de um botão fica à vista, uma vez que apareceu (ms): dá tempo de ser compreendido. */
export const BUTTON_MIN_VISIBLE_MS = 600;

/** Os dois tempos do indicador de espera. */
export interface PendingGateOptions {
  /** Depois de quanto tempo de espera o indicador aparece. */
  showAfterMs: number;
  /** Quanto fica à vista, no mínimo, depois de aparecer (0 some assim que a espera acaba). */
  minVisibleMs: number;
}

/**
 * Diz se o indicador de uma espera deve aparecer: `active` é a espera de verdade (vale na hora para quem bloqueia o
 * clique ou marca `aria-busy`); o sinal devolvido é só o **desenho**, que espera `showAfterMs` para ligar e, ligado,
 * fica `minVisibleMs`. Uma espera nova durante o mínimo o mantém aceso, sem piscar. Chamar em contexto de injeção.
 */
export function pendingGate(active: Signal<boolean>, options: PendingGateOptions): Signal<boolean> {
  const visible = signal(false);
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let shownAt = 0;

  effect(() => {
    const on = active();
    untracked(() => {
      if (on) {
        clearTimeout(hideTimer);
        hideTimer = undefined;
        if (!visible() && showTimer === undefined) {
          showTimer = setTimeout(() => {
            showTimer = undefined;
            shownAt = Date.now();
            visible.set(true);
          }, options.showAfterMs);
        }
        return;
      }
      clearTimeout(showTimer);
      showTimer = undefined;
      if (!visible()) {
        return;
      }
      const left = options.minVisibleMs - (Date.now() - shownAt);
      if (left <= 0) {
        visible.set(false);
      } else {
        hideTimer = setTimeout(() => {
          hideTimer = undefined;
          visible.set(false);
        }, left);
      }
    });
  });
  inject(DestroyRef).onDestroy(() => {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
  });
  return visible.asReadonly();
}
