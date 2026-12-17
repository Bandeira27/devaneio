import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AccountStore } from '@core/account/account-store';
import { ACCOUNT_SECTIONS, accountSectionOf } from '@core/account/account-sections';
import { whenOf } from '@shared/game/when';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { DvCopyField } from '@shared/ui/copy-field/copy-field';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvNotice } from '@shared/ui/notice/notice';
import { DvOrnament } from '@shared/ui/ornament/ornament';
import { DvRecord } from '@shared/ui/record/record';
import { DvState } from '@shared/ui/state/state';
import type { MyTable, SessionView } from '@contract/api_responses';
import { InvitesSection } from '../../components/invites-section/invites-section';
import { LibrarySection } from '../../components/library-section/library-section';
import { MyTablesSection } from '../../components/my-tables-section/my-tables-section';
import { FriendsSection } from '../../components/friends-section/friends-section';
import { AccountPageStore, type GuestSeat, type Mode } from '../../account-page.store';

/** A frase sob o título de cada seção da conta. */
const LEDES: Record<(typeof ACCOUNT_SECTIONS)[number]['id'], string> = {
  perfil: 'O que os outros veem de você e como você entra neste servidor.',
  mesas: 'As mesas guardadas na conta abrem de qualquer navegador.',
  amigos: 'Quem você chama para a mesa sem mandar link.',
  convites: 'Amigos que chamaram você para uma mesa.',
  personagens: 'As cópias guardadas, para levar a uma mesa nova.',
};

/**
 * A conta, em `/conta` e `/conta/:section`. Sem sessão, é a entrada: o login, e o cadastro e a recuperação como a mesma
 * tela com outro formulário (texto de troca embaixo, "Esqueci a senha" junto da senha), sem abas. Com sessão, é a conta
 * em seções (perfil, minhas mesas, amigos, convites, meus personagens), navegadas pela barra lateral e pelo menu do
 * cabeçalho; `/conta` sem seção vai ao perfil. É uma rota, não uma folha: é uma tarefa à parte da mesa (rule 13,
 * perguntas 1 e 2).
 *
 * Estados: carregando; conexão insegura (aviso de atenção, sem formulário: o servidor só aceita contas em HTTPS ou em
 * localhost); sem contas neste servidor; sem sessão; logado. Foco: erro de validação leva o foco ao primeiro campo
 * inválido; ao trocar de formulário o foco vai ao título da tela; o código de recuperação recebe o foco ao aparecer.
 * Teclado: tudo é nativo (campos, botões, `Enter` envia). Em tela estreita os blocos empilham.
 */
@Component({
  selector: 'dv-account-page',
  imports: [
    RouterLink,
    DvBadge,
    DvButton,
    DvCopyField,
    DvField,
    DvIcon,
    DvInput,
    DvNotice,
    DvOrnament,
    DvRecord,
    DvState,
    FriendsSection,
    LibrarySection,
    InvitesSection,
    MyTablesSection,
  ],
  providers: [AccountPageStore],
  templateUrl: './account-page.html',
  styleUrl: './account-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountPage implements OnInit {
  protected readonly store = inject(AccountPageStore);
  protected readonly account = inject(AccountStore);
  private readonly router = inject(Router);
  protected readonly fieldValue = fieldValue;
  protected readonly whenOf = whenOf;
  protected now(): number {
    return Date.now();
  }
  private readonly injector = inject(Injector);
  private destroyed = false;
  private readonly page = viewChild<ElementRef<HTMLElement>>('page');

  /** A seção do endereço (`/conta/:section`), ligada pela rota; vazia em `/conta`. */
  readonly section = input<string>();
  protected readonly current = computed(() => accountSectionOf(this.section()) ?? 'perfil');

  /** O título da tela: a seção, quem está entrando, ou só "Conta" nos estados em que não há o que fazer. */
  protected readonly heading = computed(() => {
    switch (this.account.state()) {
      case 'signed':
        return ACCOUNT_SECTIONS.find((section) => section.id === this.current())?.label ?? 'Conta';
      case 'anonymous':
        return { login: 'Entrar', signup: 'Criar conta', recover: 'Recuperar o acesso' }[
          this.store.mode()
        ];
      default:
        return 'Conta';
    }
  });
  protected readonly lede = computed(() => {
    if (this.account.state() === 'signed') {
      return LEDES[this.current()];
    }
    if (this.account.state() === 'anonymous' && this.store.mode() === 'recover') {
      return 'Use o código de recuperação que você guardou ao criar a conta. Ele vale uma vez. Sem ele, quem hospeda o servidor pode redefinir a sua senha pelo computador dele.';
    }
    return 'Com uma conta você entra nas suas mesas de qualquer navegador. Quem prefere continua jogando como convidado, só com o link do convite.';
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    // `/conta` (ou uma seção que não existe), com a conta aberta, é o perfil.
    effect(() => {
      if (this.account.signedIn() && accountSectionOf(this.section()) === null) {
        void this.router.navigate(['/conta', 'perfil'], { replaceUrl: true });
      }
    });
  }

  ngOnInit(): Promise<void> {
    return this.reload(false);
  }

  protected async submit(): Promise<void> {
    if (!(await this.store.submit())) {
      this.focusInvalid();
    } else if (this.account.recoveryCode() !== null) {
      this.focusOn('#titulo-codigo');
    } else if (this.account.signedIn()) {
      this.focusOn('#titulo-perfil');
    } else if (this.store.needsInvite() && this.store.signupCode() === '') {
      this.focusOn('#convite-cadastro');
    }
  }

  /** Relê a conta e, com ela aberta, as listas. `force` pergunta de novo ao servidor mesmo que o cabeçalho já tenha perguntado. */
  protected async reload(force = true): Promise<void> {
    await (force ? this.account.load() : this.account.ensure());
    if (this.account.signedIn()) {
      this.store.startRename();
      await Promise.all([this.store.loadSessions(), this.store.loadTables()]);
    }
  }

  /** A pessoa guardou o código: a seção some, então o foco vai ao perfil, que fica no lugar dela. */
  protected dismissCode(): void {
    this.account.dismissRecoveryCode();
    this.focusOn('#titulo-perfil');
  }

  protected async open(table: MyTable): Promise<void> {
    this.store.remember(table);
    await this.router.navigate(['/mesa', table.table_id]);
  }

  protected async saveName(): Promise<void> {
    if (!(await this.store.saveName())) {
      this.focusInvalid();
    }
  }

  protected async signOut(): Promise<void> {
    await this.store.logout();
    this.focusOn('#titulo-conta');
  }

  protected async revoke(session: SessionView): Promise<void> {
    await this.store.revoke(session);
    this.focusOn(session.current ? '#titulo-conta' : '#titulo-aparelhos');
  }

  protected async claim(seat: GuestSeat): Promise<void> {
    await this.store.claim(seat);
    this.focusOn(this.store.guestSeats().length > 0 ? '#titulo-assentos' : '#titulo-perfil');
  }

  protected setMode(mode: Mode): void {
    this.store.setMode(mode);
    this.focusOn('#titulo-conta');
  }

  protected async renewCode(): Promise<void> {
    if (await this.store.renewCode()) {
      this.focusOn('#titulo-codigo');
    } else {
      this.focusInvalid();
    }
  }

  protected async logoutOthers(): Promise<void> {
    if (!(await this.store.logoutOthers())) {
      this.focusInvalid();
    }
  }

  protected async changePassword(): Promise<void> {
    if (!(await this.store.changePassword())) {
      this.focusInvalid();
    }
  }

  private focusInvalid(): void {
    afterNextRender(
      () => {
        this.page()?.nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      },
      { injector: this.injector },
    );
  }

  /** Leva o foco a um título da página depois que a tela mudou (o botão tocado pode ter saído junto com o que ele fazia). */
  private focusOn(selector: string): void {
    if (this.destroyed) {
      return; // a pessoa saiu da tela enquanto a operação rodava
    }
    afterNextRender(
      () => this.page()?.nativeElement.querySelector<HTMLElement>(selector)?.focus(),
      { injector: this.injector },
    );
  }
}
