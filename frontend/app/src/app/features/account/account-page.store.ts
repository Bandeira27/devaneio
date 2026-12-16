import { Injectable, computed, inject, signal } from '@angular/core';
import type { MyTable, SessionView } from '@contract/api_responses';
import { AccountStore } from '@core/account/account-store';
import { ApiClient } from '@core/api/api-client';
import { ApiFailure, messageOf } from '@core/api/api-failure';
import { SessionStore } from '@core/session/session-store';
import { ConfirmSheet, type ConfirmSheetData } from '@shared/ui/confirm/confirm-sheet';
import { Sheet } from '@shared/ui/sheet/sheet';
import { Toasts } from '@shared/ui/toast/toasts';
import { firstValueFrom } from 'rxjs';

/** O que a pessoa está fazendo na tela de quem não tem sessão. */
export type Mode = 'login' | 'signup' | 'recover';

const CLAIM_CONFIRM: ConfirmSheetData = {
  title: 'Guardar na conta',
  text: 'Este assento passa a abrir pela sua conta, de qualquer navegador. O acesso de convidado dele deixa de valer: outros navegadores onde você tinha entrado como convidado perdem o acesso até você entrar com a conta.',
  action: 'Guardar na conta',
};

const HANDLE = /^[a-z0-9_-]{3,24}$/;
const MIN_PASSWORD = 8;

/** Uma mesa guardada neste navegador como convidado: pode passar para a conta. */
export interface GuestSeat {
  tableId: string;
  title: string;
  role: 'host' | 'player';
}

/**
 * O estado da tela da conta: os campos do formulário de quem não tem sessão (entrar, criar, recuperar) e as operações de
 * quem tem (aparelhos, senha, código, guardar assentos). Valida o óbvio antes de gastar o servidor (que repete a
 * validação). A senha só vive nos campos e é apagada depois de enviada.
 */
@Injectable()
export class AccountPageStore {
  readonly account = inject(AccountStore);
  private readonly api = inject(ApiClient);
  private readonly session = inject(SessionStore);
  private readonly toasts = inject(Toasts);
  private readonly sheet = inject(Sheet);

  readonly mode = signal<Mode>('login');
  readonly handle = signal('');
  readonly displayName = signal('');
  readonly password = signal('');
  readonly recoveryInput = signal('');
  /** O código do convite de cadastro, como a pessoa o digitou. */
  readonly signupCode = signal('');
  /** O servidor pediu um convite (cadastro de fora do computador dele): o campo aparece. */
  readonly needsInvite = signal(false);
  private policyAsked = false;
  readonly handleError = signal('');
  readonly nameError = signal('');
  readonly passwordError = signal('');
  readonly codeError = signal('');
  readonly inviteError = signal('');
  readonly error = signal('');
  readonly busy = signal(false);

  /** As mesas em que a conta tem assento, vindas do servidor; `null` enquanto carrega. */
  readonly tables = signal<MyTable[] | null>(null);
  readonly tablesError = signal('');
  readonly nameDraft = signal('');
  readonly renameError = signal('');

  readonly sessions = signal<SessionView[] | null>(null);
  readonly sessionsError = signal('');
  readonly currentPassword = signal('');
  readonly newPassword = signal('');
  readonly currentPasswordError = signal('');
  readonly passwordChangeError = signal('');
  /** Há uma operação da conta em andamento? Enquanto sim, os botões esperam, para um envio não atropelar o outro. */
  readonly acting = signal(false);
  readonly confirmForOthers = signal('');
  readonly othersError = signal('');
  readonly confirmForCode = signal('');
  readonly codeIssueError = signal('');
  readonly claiming = signal<string | null>(null);
  readonly claimError = signal('');
  /** Os assentos de convidado deste navegador, para guardar na conta. */
  readonly guestSeats = computed<GuestSeat[]>(() =>
    this.session
      .list()
      .filter((entry) => entry.token !== null)
      .map((entry) => ({ tableId: entry.tableId, title: entry.title, role: entry.role })),
  );

  setMode(mode: Mode): void {
    this.mode.set(mode);
    this.clearErrors();
    if (mode === 'signup') {
      void this.askSignupPolicy();
    }
  }

  /**
   * Pergunta ao servidor, uma vez, se criar conta neste acesso pede convite, para mostrar o campo do código antes de a
   * pessoa errar. Se a pergunta falha, a recusa `invite_required` do cadastro continua mostrando o campo.
   */
  private async askSignupPolicy(): Promise<void> {
    if (this.policyAsked) {
      return;
    }
    this.policyAsked = true;
    try {
      const policy = await firstValueFrom(this.api.signupPolicy());
      if (policy.requires_invite) {
        this.needsInvite.set(true);
      }
    } catch {
      this.policyAsked = false; // não deu para saber: pergunta de novo da próxima vez que abrir o cadastro
    }
  }

  /** Envia o formulário do modo atual. Devolve `false` se a validação do app barrou, para a tela levar o foco ao erro. */
  async submit(): Promise<boolean> {
    this.clearErrors();
    if (!this.validate()) {
      return false;
    }
    this.busy.set(true);
    try {
      const handle = this.handle().trim().toLowerCase();
      const password = this.password();
      switch (this.mode()) {
        case 'login':
          await this.account.login(handle, password);
          break;
        case 'recover':
          await this.account.recover(handle, this.recoveryInput().trim(), password);
          break;
        case 'signup':
          await this.account.signup({
            handle,
            display_name: this.displayName().trim(),
            password,
            ...(this.signupCode().trim() === '' ? {} : { signup_code: this.signupCode().trim() }),
          });
          break;
      }
      this.password.set('');
      this.recoveryInput.set('');
      this.startRename();
      await Promise.all([this.loadSessions(), this.loadTables()]);
      return true;
    } catch (error) {
      if (error instanceof ApiFailure && error.code === 'invite_required') {
        this.needsInvite.set(true);
      }
      this.error.set(messageOf(error));
      return true;
    } finally {
      this.busy.set(false);
    }
  }

  /** Roda uma operação com o botão em estado de envio, para não enviar duas vezes. */
  private async run<T>(work: () => Promise<T>): Promise<T> {
    this.acting.set(true);
    try {
      return await work();
    } finally {
      this.acting.set(false);
    }
  }

  async loadTables(): Promise<void> {
    this.tablesError.set('');
    try {
      this.tables.set(await this.account.tables());
    } catch (error) {
      this.tablesError.set(messageOf(error));
    }
  }

  /** Começa a editar o nome para mostrar com o que a conta tem hoje. */
  startRename(): void {
    this.nameDraft.set(this.account.account()?.display_name ?? '');
    this.renameError.set('');
  }

  async saveName(): Promise<boolean> {
    const name = this.nameDraft().trim();
    this.renameError.set('');
    if (name === '') {
      this.renameError.set('Escreva o nome que os outros vão ver.');
      return false;
    }
    return this.run(async () => {
      try {
        await this.account.rename(name);
        this.toasts.show({ message: 'Nome atualizado.' });
        return true;
      } catch (error) {
        this.renameError.set(messageOf(error));
        return false;
      }
    });
  }

  /** Esquece o que era da conta que saiu: a próxima a entrar nesta página não pode ver a lista da anterior. */
  private forget(): void {
    this.sessions.set(null);
    this.tables.set(null);
    this.tablesError.set('');
    this.sessionsError.set('');
    this.nameDraft.set('');
    this.renameError.set('');
  }

  /**
   * Guarda a mesa da conta neste navegador (sem token: ela abre pelo cookie) para o app poder abri-la. Este navegador
   * guarda um assento por mesa, e o da conta vale mais que um token de convidado que sobrou ali (que, se era deste
   * mesmo assento, já morreu no servidor).
   */
  remember(table: MyTable): void {
    this.session.saveAccountSeat(table);
  }

  async loadSessions(): Promise<void> {
    this.sessionsError.set('');
    try {
      this.sessions.set(await this.account.sessions());
    } catch (error) {
      this.sessionsError.set(messageOf(error));
    }
  }

  async revoke(session: SessionView): Promise<void> {
    this.sessionsError.set('');
    await this.run(async () => {
      try {
        await this.account.revoke(session);
        if (session.current) {
          this.forget();
        } else {
          await this.loadSessions();
          this.toasts.show({ message: 'Aparelho desconectado.' });
        }
      } catch (error) {
        this.sessionsError.set(messageOf(error));
      }
    });
  }

  async logout(): Promise<void> {
    await this.run(async () => {
      try {
        await this.account.logout();
        this.forget();
      } catch (error) {
        this.sessionsError.set(messageOf(error));
      }
    });
  }

  async logoutOthers(): Promise<boolean> {
    this.othersError.set('');
    if (this.confirmForOthers() === '') {
      this.othersError.set('Escreva a sua senha para confirmar.');
      return false;
    }
    return this.run(async () => {
      try {
        await this.account.logoutOthers(this.confirmForOthers());
        this.confirmForOthers.set('');
        await this.loadSessions();
        this.toasts.show({ message: 'Os outros aparelhos foram desconectados.' });
        return true;
      } catch (error) {
        this.othersError.set(messageOf(error));
        return false;
      }
    });
  }

  async changePassword(): Promise<boolean> {
    this.passwordChangeError.set('');
    this.currentPasswordError.set('');
    if (this.currentPassword() === '') {
      this.currentPasswordError.set('Escreva a sua senha atual.');
    }
    if (this.newPassword().length < MIN_PASSWORD) {
      this.passwordChangeError.set('A senha nova precisa ter ao menos 8 caracteres.');
    }
    if (this.currentPasswordError() !== '' || this.passwordChangeError() !== '') {
      return false;
    }
    return this.run(async () => {
      try {
        await this.account.changePassword(this.currentPassword(), this.newPassword());
        this.currentPassword.set('');
        this.newPassword.set('');
        await this.loadSessions();
        this.toasts.show({ message: 'Senha trocada. Os outros aparelhos foram desconectados.' });
        return true;
      } catch (error) {
        // Senha atual errada é do campo da senha atual; o resto (senha nova fraca, limite) é da senha nova.
        const wrongCurrent = error instanceof ApiFailure && error.code === 'invalid_credentials';
        (wrongCurrent ? this.currentPasswordError : this.passwordChangeError).set(messageOf(error));
        return false;
      }
    });
  }

  async renewCode(): Promise<boolean> {
    this.codeIssueError.set('');
    if (this.confirmForCode() === '') {
      this.codeIssueError.set('Escreva a sua senha para confirmar.');
      return false;
    }
    return this.run(async () => {
      try {
        await this.account.renewRecoveryCode(this.confirmForCode());
        this.confirmForCode.set('');
        return true;
      } catch (error) {
        this.codeIssueError.set(messageOf(error));
        return false;
      }
    });
  }

  /** Passa o assento de convidado desta mesa para a conta; neste navegador a mesa passa a abrir pelo cookie, sem token. */
  async claim(seat: GuestSeat): Promise<void> {
    this.claimError.set('');
    // Não se desfaz sozinho: o link de convidado deste assento morre, e outros navegadores perdem o acesso.
    const confirmed = await this.sheet.open<boolean>(ConfirmSheet, {
      label: CLAIM_CONFIRM.title,
      data: { ...CLAIM_CONFIRM, title: `Guardar “${seat.title}” na conta` },
    });
    if (confirmed !== true) {
      return;
    }
    this.claiming.set(seat.tableId);
    try {
      await firstValueFrom(this.api.claimSeat(seat.tableId));
      const entry = this.session.get(seat.tableId);
      if (entry !== null) {
        this.session.save(seat.tableId, { ...entry, token: null });
      }
      this.toasts.show({ message: `“${seat.title}” agora está na sua conta.` });
      await this.loadTables();
    } catch (error) {
      this.session.forgetIfLost(seat.tableId, error);
      this.claimError.set(messageOf(error));
    } finally {
      this.claiming.set(null);
    }
  }

  private validate(): boolean {
    const mode = this.mode();
    if (!HANDLE.test(this.handle().trim().toLowerCase())) {
      this.handleError.set('Use de 3 a 24 letras minúsculas, números, hífen ou sublinhado.');
    }
    if (mode === 'signup' && this.displayName().trim() === '') {
      this.nameError.set('Escreva o nome que os outros vão ver.');
    }
    if (mode === 'recover' && this.recoveryInput().trim() === '') {
      this.codeError.set('Cole o código de recuperação.');
    }
    if (this.password().length < (mode === 'login' ? 1 : MIN_PASSWORD)) {
      this.passwordError.set(
        mode === 'login' ? 'Escreva a sua senha.' : 'A senha precisa ter ao menos 8 caracteres.',
      );
    }
    if (mode === 'signup' && this.needsInvite() && this.signupCode().trim() === '') {
      this.inviteError.set('Digite o código do convite de cadastro.');
    }
    return (
      this.handleError() === '' &&
      this.nameError() === '' &&
      this.codeError() === '' &&
      this.passwordError() === '' &&
      this.inviteError() === ''
    );
  }

  private clearErrors(): void {
    for (const field of [
      this.handleError,
      this.nameError,
      this.passwordError,
      this.codeError,
      this.inviteError,
      this.error,
    ]) {
      field.set('');
    }
  }
}
