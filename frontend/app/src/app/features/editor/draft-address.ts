import { Location } from '@angular/common';
import { effect, inject, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationCancel, NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { EditorAutosave } from './editor-autosave';
import { EditorStore } from './editor.store';

/**
 * Põe no endereço de uma campanha nova o rascunho aberto (`?rascunho=<id>`): ela não tem endereço próprio, e sem isto recarregar
 * a página abriria uma em branco. Vale a cada troca de item, porque os links do editor não o levam. Só muda o que o navegador
 * mostra, sem navegar: a tela continua a mesma. Chame no construtor da página, que tem os serviços do editor.
 */
export function keepDraftInAddress(): void {
  const router = inject(Router);
  const location = inject(Location);
  const store = inject(EditorStore);
  const autosave = inject(EditorAutosave);
  const arrived = toSignal(
    router.events.pipe(
      filter((event) => event instanceof NavigationEnd || event instanceof NavigationCancel),
    ),
  );
  let shown = false;
  effect(() => {
    arrived();
    const id = store.isNew() && store.state() === 'ready' ? (autosave.draft()?.id ?? '') : '';
    untracked(() => {
      if (id === '' && !shown) {
        return; // o que o endereço já dizia (uma cópia, um rascunho que ainda abre) não é nosso
      }
      const path = router.url.split('?')[0] ?? '';
      // Saindo pelo Voltar o navegador já está em outro endereço, e uma campanha recém-finalizada ganhou o dela: não são nossos.
      if (store.navigatingAfterSave || location.path().split('?')[0] !== path) {
        return;
      }
      shown = id !== '';
      const query = id === '' ? '' : `rascunho=${encodeURIComponent(id)}`;
      // O estado vai junto: é por ele que o roteador reconhece a página ao voltar.
      location.replaceState(path, query, location.getState());
    });
  });
}
