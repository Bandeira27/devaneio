import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  effect,
  inject,
  input,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { FriendView, TableInviteView } from '@contract/api_responses';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvNotice } from '@shared/ui/notice/notice';
import { DvRecord } from '@shared/ui/record/record';
import { DvState } from '@shared/ui/state/state';
import { InviteFriendsStore, VISIBLE_FRIENDS } from './invite-friends.store';

/** De quanto em quanto tempo (ms) a lista relê os convites pendentes, para ver quem já aceitou. */
export const PENDING_REFRESH_MS = 4000;

/**
 * "Convidar um amigo" na sala de espera, só para o anfitrião que está na mesa com a conta. Os amigos da conta aparecem com
 * "Convidar"; os convidados que ainda não responderam, com "Cancelar convite". O link do convite, logo acima, continua sendo
 * o caminho de quem não é amigo. Estados: carregando, erro com "tentar de novo", sem amigos (com a saída para a conta), todos
 * já convidados, lista com teto e "ver todos". Foco: a linha que some leva o foco ao título da seção.
 */
@Component({
  selector: 'dv-invite-friends',
  imports: [RouterLink, DvButton, DvIcon, DvNotice, DvRecord, DvState],
  providers: [InviteFriendsStore],
  templateUrl: './invite-friends.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InviteFriends implements OnInit {
  /** O id da mesa, da rota. */
  readonly tableId = input.required<string>();

  protected readonly store = inject(InviteFriendsStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  constructor() {
    effect((onCleanup) => {
      const timer = setInterval(() => {
        if (!document.hidden) {
          void this.store.refreshPending(); // aba escondida não precisa saber quem aceitou
        }
      }, PENDING_REFRESH_MS);
      onCleanup(() => clearInterval(timer));
    });
  }

  ngOnInit(): void {
    this.store.tableId = this.tableId();
    void this.store.load();
  }

  protected async invite(friend: FriendView): Promise<void> {
    await this.store.invite(friend);
    this.focusTitle();
  }

  protected async cancel(invite: TableInviteView): Promise<void> {
    await this.store.cancel(invite);
    this.focusTitle();
  }

  protected showAll(): void {
    this.store.showAll.set(true);
    this.focusFirstRevealed(false);
  }

  protected showAllPending(): void {
    this.store.showAllPending.set(true);
    this.focusFirstRevealed(true);
  }

  /** O foco vai ao primeiro item que "ver todos" revelou (o botão que o tinha sumiu), e não ao título. */
  private focusFirstRevealed(pending: boolean): void {
    afterNextRender(
      () => {
        const lists = this.host.nativeElement.querySelectorAll('ul.dv-records');
        const list = pending || lists.length < 2 ? lists[0] : lists[lists.length - 1];
        const rows = list?.querySelectorAll('dv-record');
        rows?.[VISIBLE_FRIENDS]?.querySelector<HTMLElement>('button')?.focus();
      },
      { injector: this.injector },
    );
  }

  private focusTitle(): void {
    this.host.nativeElement.querySelector<HTMLElement>('#sala-amigos')?.focus();
  }
}
