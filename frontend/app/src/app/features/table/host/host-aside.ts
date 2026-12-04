import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvNotice } from '@shared/ui/notice/notice';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';
import { TableStore } from '../table.store';
import { HostDrawer } from './host-drawer';

/**
 * O painel do anfitrião: uma barra lateral à direita que **flutua sobre a mesa**, sem empurrar nada, em qualquer largura
 * (no celular ocupa a tela). Não escurece o resto: a cena segue à vista. Não é modal, então o foco não fica preso, mas
 * `Esc` o fecha de onde estiver o foco (menos quando uma folha está aberta ou outro componente já tratou a tecla); o foco entra pelo título ao abrir e volta ao botão da mesa ao fechar (quem o abre cuida
 * disso). Mostra o resultado das ações (erro ou resposta), porque a barra de ações da mesa pode estar por baixo dele.
 *
 * Entrada: nenhuma. Saída: `closed`, quando o anfitrião pede para fechar (botão ou `Esc`).
 */
@Component({
  selector: 'dv-host-aside',
  imports: [DvTooltip, DvButton, DvIcon, DvNotice, HostDrawer],
  templateUrl: './host-aside.html',
  styleUrl: './host-aside.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'onEscape($event)' },
})
export class HostAside {
  protected readonly store = inject(TableStore);
  /** O anfitrião pediu para fechar o painel. */
  readonly closed = output();

  protected onEscape(event: Event): void {
    // Uma folha (confirmar, escolher) fecha com o próprio `Esc`: esse não é para o painel.
    if (event.defaultPrevented || document.querySelector('.dv-sheet') !== null) {
      return;
    }
    this.closed.emit();
  }
}
