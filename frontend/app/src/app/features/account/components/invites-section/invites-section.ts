import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  inject,
} from '@angular/core';
import { Router } from '@angular/router';
import type { InviteView } from '@contract/api_responses';
import { DvButton } from '@shared/ui/button/button';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvNotice } from '@shared/ui/notice/notice';
import { DvRecord } from '@shared/ui/record/record';
import { InvitesStore } from './invites.store';

/**
 * Convites diretos para mesas, na seção Convites de `/conta` (vazia, diz como eles chegam; se a leitura falha, "tentar de
 * novo"). Entrar leva à mesa; recusar tira a linha e devolve o foco ao título (ou a quem vem depois, se a seção some).
 * Nome repetido na mesa abre um campo na própria linha, com o foco nele. Cada botão nomeia a mesa para o leitor de tela.
 */
@Component({
  selector: 'dv-invites-section',
  imports: [DvButton, DvField, DvIcon, DvInput, DvNotice, DvRecord],
  providers: [InvitesStore],
  templateUrl: './invites-section.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InvitesSection implements OnInit {
  protected readonly store = inject(InvitesStore);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly fieldValue = fieldValue;

  ngOnInit(): void {
    void this.store.load();
  }

  protected async enter(invite: InviteView): Promise<void> {
    if (!(await this.open(await this.store.accept(invite)))) {
      this.focusName();
    }
  }

  protected async enterNamed(invite: InviteView): Promise<void> {
    if (!(await this.open(await this.store.acceptWithName(invite)))) {
      this.focusName();
    }
  }

  protected async decline(invite: InviteView): Promise<void> {
    await this.store.decline(invite);
    this.focusSection();
  }

  /** Abre a mesa em que se entrou; `false` se não entrou (a tela segue aqui e cuida do foco). */
  private async open(tableId: string | null): Promise<boolean> {
    if (tableId === null) {
      return false;
    }
    await this.router.navigate(['/mesa', tableId]);
    return true;
  }

  /**
   * Depois de uma tentativa que não entrou: se o nome da conta já existe na mesa, o campo para outro nome aparece e
   * recebe o foco; senão o foco vai ao título da seção (ou, se a seção sumiu, ao de "Minhas mesas").
   */
  private focusName(): void {
    afterNextRender(
      () => {
        const field = this.host.nativeElement.querySelector<HTMLInputElement>('form input');
        if (field === null) {
          this.focusSection();
        } else {
          field.focus();
        }
      },
      { injector: this.injector },
    );
  }

  /** O botão que tinha o foco pode ter sumido com a linha: o foco vai ao título da seção, ou ao da próxima. */
  private focusSection(): void {
    afterNextRender(
      () => {
        const title =
          this.host.nativeElement.querySelector<HTMLElement>('#titulo-convites') ??
          document.querySelector<HTMLElement>('#titulo-minhas-mesas');
        title?.focus();
      },
      { injector: this.injector },
    );
  }
}
