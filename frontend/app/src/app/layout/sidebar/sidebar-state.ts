import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { SESSION_STORAGE } from '@core/session/session-store';

/** Onde fica guardado se a barra está recolhida (`collapsed`) ou aberta (`expanded`). */
export const SIDEBAR_KEY = 'devaneio.sidebar.v1';

/** A barra fica fixa a partir daqui (o mesmo ponto do quadro da campanha); abaixo disso é uma folha. */
const DOCKED_QUERY = '(min-width: 56rem)';

/** A barra cabe fixa ao lado da página? Lido na hora de usar, como `isWide`: não reage a girar o aparelho. */
function isDocked(): boolean {
  return typeof matchMedia === 'function' && matchMedia(DOCKED_QUERY).matches;
}

/**
 * Se a barra lateral está recolhida e, no celular, aberta. No computador o botão alterna entre aberta e só ícones, e a
 * escolha vale nas próximas visitas; no celular a barra é uma folha que começa fechada e não guarda nada. Sem
 * armazenamento (janela privada, cheio) a escolha vive só na aba.
 */
@Injectable({ providedIn: 'root' })
export class SidebarState {
  private readonly storage = inject(SESSION_STORAGE);

  /** A barra do computador está só em ícones. */
  readonly collapsed = signal(this.read());
  /** A folha da barra está aberta (celular). */
  readonly mobileOpen = signal(false);
  /** A barra cabe fixa ao lado da página (computador); acompanha a janela. */
  readonly docked = signal(isDocked());

  constructor() {
    if (typeof matchMedia !== 'function') {
      return;
    }
    const query = matchMedia(DOCKED_QUERY);
    if (typeof query.addEventListener !== 'function') {
      return;
    }
    const follow = (event: MediaQueryListEvent): void => this.docked.set(event.matches);
    query.addEventListener('change', follow);
    inject(DestroyRef).onDestroy(() => query.removeEventListener('change', follow));
  }

  /** O botão do cabeçalho: recolhe ou abre a barra do computador, ou a folha do celular. */
  toggle(): void {
    if (isDocked()) {
      this.collapsed.update((value) => !value);
      this.write(this.collapsed());
    } else {
      this.mobileOpen.update((value) => !value);
    }
  }

  /** Fecha a folha do celular (ao escolher um item ou navegar). */
  closeMobile(): void {
    this.mobileOpen.set(false);
  }

  /** O atalho `Ctrl+B` (`Cmd+B` no Mac). Deixa quieto o negrito de um campo editável e as outras combinações. */
  onKeydown(event: KeyboardEvent): void {
    const target = event.target;
    const editing = target instanceof HTMLElement && target.isContentEditable;
    const chord = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
    if (!chord || event.key.toLowerCase() !== 'b' || editing || event.defaultPrevented) {
      return;
    }
    event.preventDefault();
    this.toggle();
  }

  private read(): boolean {
    try {
      return this.storage?.getItem(SIDEBAR_KEY) === 'collapsed';
    } catch {
      return false;
    }
  }

  private write(collapsed: boolean): void {
    try {
      this.storage?.setItem(SIDEBAR_KEY, collapsed ? 'collapsed' : 'expanded');
    } catch {
      // Sem espaço ou sem permissão: a escolha dura só até fechar a aba.
    }
  }
}
