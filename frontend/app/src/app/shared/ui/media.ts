import { DestroyRef, Signal, inject, signal } from '@angular/core';

/**
 * Se a janela casa com a consulta de mídia (`(max-width: 47.99rem)`), acompanhando as mudanças. Chamar no construtor
 * (precisa de contexto de injeção); sem `matchMedia` (testes, servidor) vale `false`.
 */
export function mediaMatches(query: string): Signal<boolean> {
  const matches = signal(false);
  if (typeof matchMedia !== 'function') {
    return matches;
  }
  const list = matchMedia(query);
  matches.set(list.matches);
  if (typeof list.addEventListener === 'function') {
    const follow = (event: MediaQueryListEvent): void => matches.set(event.matches);
    list.addEventListener('change', follow);
    inject(DestroyRef).onDestroy(() => list.removeEventListener('change', follow));
  }
  return matches;
}
