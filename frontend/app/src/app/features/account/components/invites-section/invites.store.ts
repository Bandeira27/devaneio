import { Injectable, inject, signal } from '@angular/core';
import type { InviteView } from '@contract/api_responses';
import { ApiClient } from '@core/api/api-client';
import { ApiFailure, messageOf } from '@core/api/api-failure';
import { SessionStore } from '@core/session/session-store';
import { Toasts } from '@shared/ui/toast/toasts';
import { firstValueFrom } from 'rxjs';

/**
 * Os convites diretos que a conta recebeu: ler, recusar e aceitar. Aceitar entra com o nome para mostrar da conta; se
 * esse nome já existe na mesa o servidor recusa com `name_taken` (o convite continua valendo) e a linha pede outro nome.
 */
@Injectable()
export class InvitesStore {
  private readonly api = inject(ApiClient);
  private readonly session = inject(SessionStore);
  private readonly toasts = inject(Toasts);

  /** `null` enquanto carrega. */
  readonly list = signal<InviteView[] | null>(null);
  readonly error = signal('');
  /** O convite que está sendo respondido agora; trava os outros botões. */
  readonly acting = signal<string | null>(null);
  /** A mesa cujo convite pede outro nome (o nome da conta já existe lá), com o nome que se digita. */
  readonly naming = signal<string | null>(null);
  readonly name = signal('');
  readonly nameError = signal('');

  async load(keepError = false): Promise<void> {
    if (!keepError) {
      this.error.set('');
    }
    try {
      this.list.set(await firstValueFrom(this.api.myInvites()));
    } catch (error) {
      this.error.set(messageOf(error));
    }
  }

  /** Entra na mesa; devolve o id dela para a tela abrir, ou `null` se não entrou. */
  async accept(invite: InviteView, name?: string): Promise<string | null> {
    this.acting.set(invite.table_id);
    this.nameError.set('');
    try {
      const seat = await firstValueFrom(
        this.api.acceptInvite(invite.table_id, name === undefined ? {} : { name }),
      );
      this.session.saveAccountSeat(seat);
      return seat.table_id;
    } catch (error) {
      if (error instanceof ApiFailure && error.code === 'name_taken') {
        if (this.naming() !== invite.table_id) {
          this.name.set('');
        }
        this.naming.set(invite.table_id);
        this.nameError.set(
          name === undefined
            ? 'O seu nome já existe nessa mesa. Escolha outro para entrar.'
            : messageOf(error),
        );
      } else {
        this.naming.set(null);
        this.error.set(messageOf(error));
        await this.load(true); // relê a lista sem apagar o motivo da falha
      }
      return null;
    } finally {
      this.acting.set(null);
    }
  }

  /** Entra com o nome digitado; vazio não vai ao servidor. */
  async acceptWithName(invite: InviteView): Promise<string | null> {
    const name = this.name().trim();
    if (name === '') {
      this.nameError.set('Escreva o nome que você usará nessa mesa.');
      return null;
    }
    return this.accept(invite, name);
  }

  /** Recusa sem avisar o anfitrião. */
  async decline(invite: InviteView): Promise<void> {
    this.acting.set(invite.table_id);
    try {
      await firstValueFrom(this.api.declineInvite(invite.table_id));
      this.toasts.show({ message: `Convite para “${invite.title}” recusado.` });
      this.error.set('');
      if (this.naming() === invite.table_id) {
        this.naming.set(null);
      }
      await this.load();
    } catch (error) {
      this.error.set(messageOf(error));
      await this.load(true);
    } finally {
      this.acting.set(null);
    }
  }
}
