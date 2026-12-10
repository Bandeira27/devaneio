import { Injectable, computed, inject, signal } from '@angular/core';
import type { FriendView, TableInviteView } from '@contract/api_responses';
import { ApiClient } from '@core/api/api-client';
import { ApiFailure, messageOf } from '@core/api/api-failure';
import { Toasts } from '@shared/ui/toast/toasts';
import { firstValueFrom } from 'rxjs';

/** Quantos amigos a lista mostra antes de pedir "ver todos". */
export const VISIBLE_FRIENDS = 6;

/**
 * Convidar amigos para a mesa (só o anfitrião com conta): lê os amigos da conta e os convites pendentes da mesa, convida e
 * cancela. Amigo que o servidor diz já estar na mesa sai da lista local (o servidor é quem sabe, e a lista de jogadores
 * não traz o id da conta).
 */
@Injectable()
export class InviteFriendsStore {
  private readonly api = inject(ApiClient);
  private readonly toasts = inject(Toasts);

  tableId = '';
  /** `null` enquanto carrega. */
  readonly friends = signal<FriendView[] | null>(null);
  readonly pending = signal<TableInviteView[]>([]);
  readonly error = signal('');
  /** O id da conta que está sendo convidada ou cancelada agora. */
  readonly acting = signal<string | null>(null);
  readonly showAll = signal(false);
  readonly showAllPending = signal(false);
  private readonly seated = signal<ReadonlySet<string>>(new Set());

  /** Os amigos que ainda dá para convidar: sem convite pendente e sem os que o servidor disse que já estão na mesa. */
  readonly invitable = computed(() => {
    const pending = new Set(this.pending().map((invite) => invite.account_id));
    return (this.friends() ?? []).filter(
      (friend) => !pending.has(friend.id) && !this.seated().has(friend.id),
    );
  });
  readonly shownPending = computed(() =>
    this.showAllPending() ? this.pending() : this.pending().slice(0, VISIBLE_FRIENDS),
  );
  readonly shown = computed(() =>
    this.showAll() ? this.invitable() : this.invitable().slice(0, VISIBLE_FRIENDS),
  );

  async load(): Promise<void> {
    try {
      const [list, pending] = await Promise.all([
        firstValueFrom(this.api.friends()),
        firstValueFrom(this.api.tableInvites(this.tableId)),
      ]);
      this.friends.set(list.friends);
      this.pending.set(pending);
      this.error.set('');
    } catch (error) {
      this.error.set(messageOf(error));
    }
  }

  /** Só relê os convites pendentes (para ver quem já aceitou); falha em silêncio, a próxima leitura tenta de novo. */
  async refreshPending(): Promise<void> {
    if (this.acting() !== null || this.friends() === null) {
      return; // uma ação em curso é mais nova que esta leitura, e sem a lista de amigos não há o que atualizar
    }
    try {
      const before = this.pending();
      const next = await firstValueFrom(this.api.tableInvites(this.tableId));
      if (this.acting() !== null) {
        return;
      }
      const still = new Set(next.map((invite) => invite.account_id));
      // Quem tinha convite e deixou de ter, sem eu ter cancelado, aceitou (ou entrou por outro caminho): já está na mesa.
      const entered = before
        .filter((invite) => !still.has(invite.account_id))
        .map((i) => i.account_id);
      if (entered.length > 0) {
        this.seated.update((ids) => new Set([...ids, ...entered]));
      }
      this.pending.set(next);
    } catch {
      // sem aviso: a sala se relê a cada poucos segundos
    }
  }

  async invite(friend: FriendView): Promise<void> {
    this.acting.set(friend.id);
    try {
      this.pending.set(
        await firstValueFrom(this.api.inviteFriend(this.tableId, { account_id: friend.id })),
      );
      this.error.set('');
      this.toasts.show({ message: `Convite enviado a ${friend.display_name}.` });
    } catch (error) {
      if (error instanceof ApiFailure && error.code === 'already_seated') {
        this.seated.update((ids) => new Set(ids).add(friend.id));
      }
      this.error.set(messageOf(error));
    } finally {
      this.acting.set(null);
    }
  }

  async cancel(invite: TableInviteView): Promise<void> {
    this.acting.set(invite.account_id);
    try {
      this.pending.set(
        await firstValueFrom(this.api.cancelInvite(this.tableId, invite.account_id)),
      );
      this.error.set('');
      this.toasts.show({ message: `Convite a ${invite.display_name} cancelado.` });
    } catch (error) {
      this.error.set(messageOf(error));
      await this.refreshPending();
    } finally {
      this.acting.set(null);
    }
  }
}
