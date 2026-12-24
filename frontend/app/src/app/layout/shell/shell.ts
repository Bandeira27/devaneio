import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  computed,
  effect,
  inject,
  untracked,
  viewChild,
} from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AccountStore } from '@core/account/account-store';
import { CampaignCatalog } from '@core/catalog/campaign-catalog';
import { DvBrand } from '@shared/ui/brand/brand';
import { DvButton } from '@shared/ui/button/button';
import { focusElement, isFocusFree } from '@shared/ui/focus';
import { DvIcon } from '@shared/ui/icon/icon';
import { mediaMatches } from '@shared/ui/media';
import { Sheet } from '@shared/ui/sheet/sheet';
import { DvState } from '@shared/ui/state/state';
import { DvToastRegion } from '@shared/ui/toast/toast-region';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';
import { AccountMenu } from '../account-menu/account-menu';
import { DvSidebar } from '../sidebar/sidebar';
import { SidebarContent } from '../sidebar/sidebar-content';
import { SidebarSheet } from '../sidebar/sidebar-sheet';
import { SidebarState } from '../sidebar/sidebar-state';
import { OPENING_TEXT, RoutePending } from './route-pending';

/**
 * O shell do app: link de pular, a barra lateral de navegação, o cabeçalho e o contêiner por onde as páginas entram.
 *
 * A barra (`dv-sidebar`) está em todas as telas. No computador (a partir de 56rem) é uma coluna presa na janela, aberta
 * ou só com ícones; no celular ela é uma gaveta da esquerda, aberta pelo mesmo botão. O botão fica na ponta esquerda do
 * cabeçalho, onde está sempre, com a barra aberta, recolhida ou fechada; `Ctrl+B` (`Cmd+B`) faz o mesmo. No celular a
 * marca fica no cabeçalho, porque a barra está fechada.
 *
 * Depois de cada navegação o foco vai para o `h1` da nova tela, para o leitor de tela dizer onde o usuário chegou. Toda troca
 * de tela (`RoutePending`) é coberta pela chave de abertura, por ao menos 600 ms: o carregamento é a transição.
 */
@Component({
  selector: 'dv-shell',
  imports: [
    RouterLink,
    RouterOutlet,
    AccountMenu,
    DvBrand,
    DvButton,
    DvIcon,
    DvSidebar,
    DvState,
    DvToastRegion,
    DvTooltip,
  ],
  providers: [RoutePending],
  templateUrl: './shell.html',
  styleUrl: './shell.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown)': 'sidebar.onKeydown($event)' },
})
export class Shell {
  protected readonly pending = inject(RoutePending);
  protected readonly sidebar = inject(SidebarState);
  protected readonly content = inject(SidebarContent);
  private readonly sheet = inject(Sheet);
  private readonly injector = inject(Injector);
  /** A barra está à vista: aberta no computador, ou com a gaveta aberta no celular. */
  protected readonly expanded = computed(() =>
    this.sidebar.docked() ? !this.sidebar.collapsed() : this.sidebar.mobileOpen(),
  );
  protected readonly toggleLabel = computed(() =>
    this.expanded() ? 'Recolher a barra lateral' : 'Abrir a barra lateral',
  );
  /** Janela de 22rem (352 px) ou menos: a marca fica só com o ícone, para sobrar largura à conta, na ponta direita. */
  protected readonly tight = mediaMatches('(max-width: 22rem)');
  private sheetOpen = false;
  protected readonly openingText = OPENING_TEXT;
  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');
  private readonly side = viewChild.required('side', { read: ElementRef<HTMLElement> });
  private waiting: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    // A barra lista as campanhas em todas as telas: pergunta ao servidor uma vez, para quem ainda não perguntou.
    void inject(CampaignCatalog).ensure();
    // O menu da conta, no cabeçalho, também vale em todas as telas.
    void inject(AccountStore).ensure();
    // No celular, "abrir" é abrir a gaveta; ela avisa quando fecha (Esc, toque no fundo ou um destino escolhido).
    effect(() => {
      if (this.sidebar.mobileOpen()) {
        untracked(() => void this.openDrawer());
      }
    });
    effect(() => this.sidebar.setTight(this.content.tight()));
    this.publishSideWidth();
    this.lockScrollWhileCovered();
    const subscription = inject(Router)
      .events.pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(() => this.focusHeadingWhenReady());
    inject(DestroyRef).onDestroy(() => {
      subscription.unsubscribe();
      clearTimeout(this.waiting);
    });
  }

  /**
   * Publica a largura da barra lateral em `--dv-side-width` na raiz (zero quando não há coluna, no celular): quem está
   * preso à janela (o cartão da conversa da mesa) precisa dela para achar o centro da página.
   */
  private publishSideWidth(): void {
    effect((onCleanup) => {
      const element = this.side().nativeElement as HTMLElement;
      if (typeof ResizeObserver === 'undefined') {
        return;
      }
      const root = document.documentElement;
      const publish = (): void => {
        root.style.setProperty(
          '--dv-side-width',
          `${Math.round(element.getBoundingClientRect().width)}px`,
        );
      };
      const observer = new ResizeObserver(publish);
      observer.observe(element);
      publish();
      onCleanup(() => {
        observer.disconnect();
        root.style.removeProperty('--dv-side-width');
      });
    });
  }

  /**
   * Com a chave sobre a página, a página de baixo volta ao topo e não rola: o documento fica travado (`dv-scroll-locked`, em
   * `styles/base.css`). A barra de rolagem some com o travamento, então a largura dela é devolvida em `padding-right`,
   * e a chave não se mexe na horizontal.
   */
  private lockScrollWhileCovered(): void {
    effect((onCleanup) => {
      if (!this.pending.visible()) {
        return;
      }
      const root = document.documentElement;
      root.scrollTop = 0; // a chave nasce no ponto de sempre, mesmo vindo de uma tela rolada; a tela nova também abre no topo
      const bar = window.innerWidth - root.clientWidth;
      root.classList.add('dv-scroll-locked');
      if (bar > 0 && root.clientWidth > 0) {
        root.style.paddingRight = `${bar}px`;
      }
      onCleanup(() => {
        root.classList.remove('dv-scroll-locked');
        root.style.removeProperty('padding-right');
      });
    });
  }

  private async openDrawer(): Promise<void> {
    if (this.sheetOpen) {
      return;
    }
    this.sheetOpen = true;
    await this.sheet.open(SidebarSheet, {
      label: 'Navegação principal',
      side: 'start',
      injector: this.injector,
    });
    this.sheetOpen = false;
    this.sidebar.closeMobile();
  }

  /** O link "Pular para o conteúdo": com rota por hash, `href="#..."` navegaria, então o foco é movido à mão. */
  protected skip(event: Event): void {
    event.preventDefault();
    this.main().nativeElement.focus();
  }

  /**
   * Leva o foco ao `h1` da tela nova. Telas que carregam dados só ganham o `h1` depois: espera até 3 s por ele e
   * desiste se o usuário já foi para outro lugar (não rouba o foco de quem está digitando).
   */
  private focusHeadingWhenReady(): void {
    const main = this.main().nativeElement;
    const start = performance.now();
    const attempt = (): void => {
      const heading = main.querySelector('h1');
      const idle = isFocusFree(main); // quem já está num campo do conteúdo não perde o foco
      if (heading && idle) {
        focusElement(heading);
        return;
      }
      if (!heading && idle && performance.now() - start < 3000) {
        this.waiting = setTimeout(attempt, 100);
      }
    };
    clearTimeout(this.waiting);
    this.waiting = setTimeout(attempt);
  }
}
