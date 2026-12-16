import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AccountStore } from '@core/account/account-store';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon, type IconName } from '@shared/ui/icon/icon';

/** Uma área da conta no menu: leva à seção de `/conta/:section`. */
interface MenuItem {
  section: string;
  label: string;
  icon: IconName;
}

/** O menu é a porta: "Minha conta" leva ao perfil, e "Minhas mesas" fica só na barra (a página Mesas da campanha já as lista). */
const ITEMS: readonly MenuItem[] = [
  { section: 'perfil', label: 'Minha conta', icon: 'person' },
  { section: 'amigos', label: 'Amigos', icon: 'talk' },
  { section: 'convites', label: 'Convites', icon: 'mail' },
  { section: 'personagens', label: 'Meus personagens', icon: 'sheet' },
];

/**
 * A conta no canto direito do cabeçalho (rule 13: menu de três ou mais ações). Sem conta, um "Entrar" que leva a
 * `/conta`. Com conta, o botão mostra o avatar genérico, o nome e o usuário (no celular, só o avatar) e abre o menu:
 * as áreas da conta e "Sair". Se o servidor não aceita contas (endereço sem HTTPS ou sem contas), o botão "Sem conta aqui"
 * abre a explicação num painel, e quem joga como convidado segue como sempre.
 *
 * Teclado: Enter, Espaço ou seta para baixo abrem e levam o foco ao primeiro item; as setas, Home e End andam pelos itens;
 * Esc fecha e devolve o foco ao botão; Tab fecha. Clicar fora fecha. O estado é do servidor (`AccountStore`): enquanto ele
 * ainda não respondeu, o canto fica vazio, para a página não pular.
 */
@Component({
  selector: 'dv-account-menu',
  imports: [NgTemplateOutlet, RouterLink, DvButton, DvIcon],
  templateUrl: './account-menu.html',
  styleUrl: './account-menu.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:click)': 'closeOutside($event)',
    '(document:keydown.escape)': 'closeAndFocus()',
  },
})
export class AccountMenu {
  protected readonly account = inject(AccountStore);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly trigger = viewChild<ElementRef<HTMLElement>>('trigger');

  protected readonly items = ITEMS;
  protected readonly open = signal(false);
  protected readonly name = computed(() => this.account.account()?.display_name ?? '');
  protected readonly handle = computed(() => this.account.account()?.handle ?? '');
  /** O servidor não aceita contas aqui: o botão explica em vez de oferecer a entrada. */
  protected readonly unusable = computed(() => {
    const state = this.account.state();
    return state === 'insecure' || state === 'unavailable';
  });
  protected readonly explanation = computed(() =>
    this.account.state() === 'insecure'
      ? 'Este endereço não é seguro, e o servidor só aceita contas em HTTPS ou no próprio computador dele: uma senha não pode viajar aberta pela rede. Peça a quem hospeda que ponha o servidor atrás de HTTPS. Enquanto isso você joga como convidado, só com o link do convite.'
      : 'Quem hospeda não ligou as contas neste servidor. Você joga como convidado, só com o link do convite.',
  );

  protected toggle(focusFirst: boolean): void {
    const next = !this.open();
    this.open.set(next);
    if (next && focusFirst) {
      queueMicrotask(() => this.itemEls()[0]?.focus());
    }
  }

  protected async signOut(): Promise<void> {
    this.open.set(false);
    await this.account.logout();
    await this.router.navigateByUrl('/');
  }

  protected closeOutside(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.open.set(false);
    }
  }

  protected closeAndFocus(): void {
    if (this.open()) {
      this.open.set(false);
      this.trigger()?.nativeElement.focus();
    }
  }

  /** Setas, Home e End andam pelos itens do menu; Tab fecha, para o foco seguir a ordem da página. */
  protected onMenuKey(event: KeyboardEvent): void {
    const items = this.itemEls();
    const index = items.indexOf(document.activeElement as HTMLElement);
    const move = (to: number): void => {
      event.preventDefault();
      items[(to + items.length) % items.length]?.focus();
    };
    switch (event.key) {
      case 'ArrowDown':
        move(index + 1);
        break;
      case 'ArrowUp':
        move(index - 1);
        break;
      case 'Home':
        move(0);
        break;
      case 'End':
        move(items.length - 1);
        break;
      case 'Tab':
        this.open.set(false);
        break;
    }
  }

  /** Abre o menu com a seta para baixo, como quem usa o teclado espera de um botão de menu. */
  protected onTriggerKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!this.open()) {
        this.toggle(true);
      } else {
        this.itemEls()[0]?.focus();
      }
    }
  }

  private itemEls(): HTMLElement[] {
    return Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('[role="menuitem"]'));
  }
}
