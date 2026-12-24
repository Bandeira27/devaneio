import { ElementRef, effect, inject, untracked, type Signal } from '@angular/core';
import type { ItemKind } from '@shared/game/references';
import { focusElement } from '@shared/ui/focus';
import { EditorDesk } from './editor-desk';

/**
 * Leva o foco ao título da página de um grupo quando o último item dele foi removido: a ficha saiu da tela, e o foco
 * cairia no topo do documento. Chame no construtor da página.
 */
export function focusTitle(
  kind: ItemKind | (() => ItemKind),
  heading: Signal<ElementRef<HTMLElement>>,
): void {
  const desk = inject(EditorDesk);
  effect(() => {
    const request = desk.focus();
    const element = heading().nativeElement;
    const mine = typeof kind === 'function' ? kind() : kind;
    if (request?.kind === mine && request.position === null) {
      untracked(() => desk.focus.set(null));
      focusElement(element);
    }
  });
}
