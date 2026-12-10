import { ChangeDetectionStrategy, Component, ElementRef, OnInit, inject } from '@angular/core';
import { DvButton } from '@shared/ui/button/button';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvNotice } from '@shared/ui/notice/notice';
import { DvRecord } from '@shared/ui/record/record';
import { DvState } from '@shared/ui/state/state';
import { FriendsStore } from './friends.store';

/**
 * Amigos na tela da conta: pedidos recebidos (aceitar ou recusar) no alto, os amigos, os pedidos enviados e o campo para
 * pedir amizade pelo usuário. Só nome para mostrar e usuário: nada de mesas, aparelhos nem personagens do outro.
 * Estados: carregando, erro com "tentar de novo", vazio explicado, lista. Foco: erro no campo leva o foco a ele; teclado
 * e leitor de tela vêm dos controles nativos, e cada botão nomeia a pessoa. Em tela estreita as ações descem para uma
 * linha própria (`dv-record`).
 */
@Component({
  selector: 'dv-friends-section',
  imports: [DvButton, DvField, DvIcon, DvInput, DvNotice, DvRecord, DvState],
  providers: [FriendsStore],
  templateUrl: './friends-section.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FriendsSection implements OnInit {
  protected readonly store = inject(FriendsStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly fieldValue = fieldValue;

  ngOnInit(): void {
    void this.store.load();
  }

  protected async ask(): Promise<void> {
    if (!(await this.store.ask())) {
      this.host.nativeElement
        .querySelector<HTMLInputElement>('input[aria-invalid="true"]')
        ?.focus();
    }
  }

  /** A linha da ação some quando a lista muda: o foco vai ao título da seção, para não cair no corpo da página. */
  protected async respond(done: Promise<void>): Promise<void> {
    await done;
    this.focusTitle();
  }

  protected showAll(): void {
    this.store.showAll.set(true);
    this.focusTitle();
  }

  private focusTitle(): void {
    this.host.nativeElement.querySelector<HTMLElement>('#titulo-amigos')?.focus();
  }
}
