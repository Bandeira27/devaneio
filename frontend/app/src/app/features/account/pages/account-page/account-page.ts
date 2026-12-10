import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  inject,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AccountStore } from '@core/account/account-store';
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
import { FriendsSection } from '../../components/friends-section/friends-section';
import { AccountPageStore, type GuestSeat, type Mode } from '../../account-page.store';

/**
 * A conta: entrar, criar conta e recuperar o acesso (quem não tem sessão); aparelhos conectados, senha, código de
 * recuperação e assentos de convidado para guardar na conta (quem tem). É uma rota, não uma folha: é uma tarefa à parte
 * da mesa, que a pessoa faz de cabeça no que está fazendo (rule 13, perguntas 1 e 2).
 *
 * Estados: carregando; conexão insegura (aviso de atenção, sem formulário: o servidor só aceita contas em HTTPS ou em
 * localhost); sem contas neste servidor; sem sessão; logado. Foco: erro de validação leva o foco ao primeiro campo
 * inválido; ao trocar de modo o foco vai ao título do formulário; o código de recuperação recebe o foco ao aparecer.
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
  private readonly formTitle = viewChild<ElementRef<HTMLElement>>('formTitle');

  protected readonly modes: readonly { mode: Mode; label: string }[] = [
    { mode: 'login', label: 'Entrar' },
    { mode: 'signup', label: 'Criar conta' },
  ];

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
  }

  ngOnInit(): Promise<void> {
    return this.reload();
  }

  protected async submit(): Promise<void> {
    if (!(await this.store.submit())) {
      this.focusInvalid();
    } else if (this.account.recoveryCode() !== null) {
      this.focusOn('#titulo-codigo');
    } else if (this.account.signedIn()) {
      this.focusOn('#titulo-perfil');
    } else if (this.store.needsInvite() && this.store.inviteLink() === '') {
      this.focusOn('#convite-link');
    }
  }

  protected async reload(): Promise<void> {
    await this.account.load();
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
    afterNextRender(() => this.formTitle()?.nativeElement.focus(), { injector: this.injector });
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
