import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { AccountStarted, AccountView, MyTable, SessionView } from '@contract/api_responses';
import type { SignupRequest } from '@contract/api_requests';
import { ApiClient } from '../api/api-client';
import { ApiFailure } from '../api/api-failure';

/**
 * O que o app sabe da conta: `unknown` (ainda perguntando), `anonymous` (sem sessão), `signed` (logado), `insecure`
 * (o servidor só aceita contas em conexão segura), `unavailable` (este servidor não tem contas) ou `failed` (não respondeu: vale tentar de novo).
 */
export type AccountState =
  'unknown' | 'anonymous' | 'signed' | 'insecure' | 'unavailable' | 'failed';

/**
 * A conta de quem usa o app, só como o servidor diz. O token da sessão mora num cookie `HttpOnly` que o app nunca lê:
 * saber se há sessão é perguntar a `GET /accounts/me` (rule 05 item 26). O código de recuperação só aparece na resposta
 * que o emite e fica aqui, na memória, até a pessoa dizer que o guardou.
 */
@Injectable({ providedIn: 'root' })
export class AccountStore {
  private readonly api = inject(ApiClient);

  readonly state = signal<AccountState>('unknown');
  readonly account = signal<AccountView | null>(null);
  /** O código de recuperação recém-emitido, que a tela mostra uma vez; `null` depois de guardado. */
  readonly recoveryCode = signal<string | null>(null);
  readonly signedIn = computed(() => this.state() === 'signed');

  private loading: Promise<void> | null = null;

  /** Pergunta ao servidor só se ainda não perguntou (o cabeçalho e a tela de conta pedem ao mesmo tempo). */
  ensure(): Promise<void> {
    if (this.state() !== 'unknown') {
      return Promise.resolve();
    }
    this.loading ??= this.load().finally(() => (this.loading = null));
    return this.loading;
  }

  /** Pergunta ao servidor quem está logado e atualiza o estado. */
  async load(): Promise<void> {
    try {
      this.become(await firstValueFrom(this.api.me()));
    } catch (error) {
      this.state.set(stateAfter(error));
      this.account.set(null);
    }
  }

  async signup(request: SignupRequest): Promise<void> {
    this.start(await firstValueFrom(this.api.signup(request)));
  }

  async login(handle: string, password: string): Promise<void> {
    this.start(await firstValueFrom(this.api.login({ handle, password })));
  }

  async recover(handle: string, code: string, password: string): Promise<void> {
    this.start(await firstValueFrom(this.api.recover({ handle, code, password })));
  }

  /** Troca o nome para mostrar e atualiza a conta que o app mostra. */
  async rename(displayName: string): Promise<void> {
    this.account.set(await firstValueFrom(this.api.renameAccount({ display_name: displayName })));
  }

  tables(): Promise<MyTable[]> {
    return firstValueFrom(this.api.myTables());
  }

  async logout(): Promise<void> {
    await firstValueFrom(this.api.logout());
    this.state.set('anonymous');
    this.account.set(null);
    this.recoveryCode.set(null);
  }

  sessions(): Promise<SessionView[]> {
    return firstValueFrom(this.api.mySessions());
  }

  /** Encerra a sessão de um aparelho; se for a deste navegador, o app volta a ser anônimo. */
  async revoke(session: SessionView): Promise<void> {
    await firstValueFrom(this.api.revokeSession(session.id));
    if (session.current) {
      this.state.set('anonymous');
      this.account.set(null);
      this.recoveryCode.set(null);
    }
  }

  async logoutOthers(password: string): Promise<void> {
    await firstValueFrom(this.api.logoutOthers({ password }));
  }

  async changePassword(current: string, next: string): Promise<void> {
    await firstValueFrom(this.api.changePassword({ current, new: next }));
  }

  /** Gera outro código (o anterior deixa de valer) e o guarda para a tela mostrar. */
  async renewRecoveryCode(password: string): Promise<void> {
    const issued = await firstValueFrom(this.api.newRecoveryCode({ password }));
    this.recoveryCode.set(issued.recovery_code);
  }

  /** A pessoa guardou o código: a tela deixa de mostrá-lo. */
  dismissRecoveryCode(): void {
    this.recoveryCode.set(null);
  }

  private start(started: AccountStarted): void {
    this.become(started.account);
    this.recoveryCode.set(started.recovery_code ?? null);
  }

  private become(account: AccountView): void {
    this.account.set(account);
    this.state.set('signed');
  }
}

/** O estado depois de `GET /accounts/me` falhar: 401 é só "sem sessão"; o resto diz por que contas não servem aqui. */
function stateAfter(error: unknown): AccountState {
  if (error instanceof ApiFailure) {
    if (error.status === 401) {
      return 'anonymous';
    }
    if (error.code === 'https_required') {
      return 'insecure';
    }
    if (error.status === 404) {
      return 'unavailable';
    }
  }
  return 'failed';
}
