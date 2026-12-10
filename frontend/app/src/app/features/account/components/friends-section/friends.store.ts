import { Injectable, computed, inject, signal } from '@angular/core';
import type { FriendView, FriendsList } from '@contract/api_responses';
import { ApiClient } from '@core/api/api-client';
import { messageOf } from '@core/api/api-failure';
import { ConfirmSheet } from '@shared/ui/confirm/confirm-sheet';
import { Sheet } from '@shared/ui/sheet/sheet';
import { Toasts } from '@shared/ui/toast/toasts';
import { firstValueFrom } from 'rxjs';

/** Quantos amigos a lista mostra antes de pedir "ver todos" (rule 13: o que cresce ganha teto). */
export const VISIBLE_FRIENDS = 8;

/**
 * Os amigos da conta: a lista vinda do servidor, o pedido pelo usuário e as respostas a pedidos. Cada operação do servidor
 * devolve a lista atualizada, que passa a valer sem nova leitura. Não guarda nada além do que o servidor diz.
 */
@Injectable()
export class FriendsStore {
  private readonly api = inject(ApiClient);
  private readonly sheet = inject(Sheet);
  private readonly toasts = inject(Toasts);

  /** `null` enquanto carrega. */
  readonly list = signal<FriendsList | null>(null);
  readonly error = signal('');
  readonly handle = signal('');
  readonly askError = signal('');
  /** O id de quem está sendo respondido ou desfeito agora; trava os outros botões. */
  readonly acting = signal<string | null>(null);
  readonly asking = signal(false);
  readonly showAll = signal(false);

  readonly shownFriends = computed(() => {
    const friends = this.list()?.friends ?? [];
    return this.showAll() ? friends : friends.slice(0, VISIBLE_FRIENDS);
  });
  readonly hiddenFriends = computed(
    () => (this.list()?.friends.length ?? 0) - this.shownFriends().length,
  );

  async load(keepError = false): Promise<void> {
    if (!keepError) {
      this.error.set('');
    }
    try {
      this.list.set(await firstValueFrom(this.api.friends()));
    } catch (error) {
      this.error.set(messageOf(error));
    }
  }

  /** Pede amizade; `true` se o pedido foi (ou já virou amizade). */
  async ask(): Promise<boolean> {
    if (this.asking()) {
      return false;
    }
    const handle = this.handle().trim().toLowerCase();
    this.askError.set('');
    if (handle === '') {
      this.askError.set('Escreva o usuário da pessoa.');
      return false;
    }
    this.asking.set(true);
    try {
      const list = await firstValueFrom(this.api.askFriend({ handle }));
      this.list.set(list);
      this.handle.set('');
      const became = list.friends.some((friend) => friend.handle === handle);
      this.toasts.show({
        message: became ? `Você e ${handle} agora são amigos.` : `Pedido enviado a ${handle}.`,
      });
      return true;
    } catch (error) {
      this.askError.set(messageOf(error));
      return false;
    } finally {
      this.asking.set(false);
    }
  }

  async accept(person: FriendView): Promise<void> {
    await this.change(
      person,
      () => this.api.acceptFriend(person.id),
      `Agora você e ${person.handle} são amigos.`,
    );
  }

  /** Recusa um pedido recebido; não avisa a outra pessoa. */
  async decline(person: FriendView): Promise<void> {
    await this.change(person, () => this.api.removeFriend(person.id), 'Pedido recusado.');
  }

  async cancel(person: FriendView): Promise<void> {
    await this.change(person, () => this.api.removeFriend(person.id), 'Pedido cancelado.');
  }

  /** Desfaz a amizade dos dois lados; pede confirmação porque a outra pessoa também deixa de ser sua amiga. */
  async remove(person: FriendView): Promise<void> {
    const confirmed = await this.sheet.open<boolean>(ConfirmSheet, {
      label: 'Desfazer amizade',
      data: {
        title: `Desfazer a amizade com ${person.display_name}?`,
        text: 'Vocês deixam de ser amigos nos dois lados. A outra pessoa não é avisada, e vocês podem pedir amizade de novo.',
        action: 'Desfazer amizade',
      },
    });
    if (confirmed === true) {
      await this.change(person, () => this.api.removeFriend(person.id), 'Amizade desfeita.');
    }
  }

  private async change(
    person: FriendView,
    call: () => ReturnType<ApiClient['friends']>,
    done: string,
  ): Promise<void> {
    this.acting.set(person.id);
    try {
      this.list.set(await firstValueFrom(call()));
      this.error.set('');
      this.toasts.show({ message: done });
    } catch (error) {
      this.error.set(messageOf(error));
      await this.load(true); // relê a lista sem apagar o motivo da falha
    } finally {
      this.acting.set(null);
    }
  }
}
