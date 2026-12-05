import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';
import { HostSession } from '../../host/host-session';
import { TableStore } from '../../table.store';
import { BookContent } from '../book-content/book-content';

/**
 * O Livro do jogador: uma barra à direita que **flutua sobre a mesa** (o mesmo comportamento e o mesmo visual do painel
 * do anfitrião: sem empurrar nada, a cena à vista, tela cheia no celular, `Esc` fecha menos com uma folha aberta). O
 * que ela mostra (e quando relê) é de `BookContent`. O foco entra pelo título ao abrir e volta ao botão da mesa ao
 * fechar (quem o abre cuida disso). "Tela cheia" leva à página do Livro (`/mesa/:id/livro`) e fecha a barra.
 *
 * Entrada: nenhuma. Saída: `closed`, quando a pessoa pede para fechar (botão ou `Esc`).
 */
@Component({
  selector: 'dv-book-aside',
  imports: [DvTooltip, DvButton, DvIcon, BookContent, RouterLink],
  templateUrl: './book-aside.html',
  styleUrl: '../../host/host-aside.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'onEscape($event)' },
})
export class BookAside {
  protected readonly store = inject(TableStore);
  private readonly session = inject(HostSession);
  /** A pessoa pediu para fechar o Livro. */
  readonly closed = output();

  protected onEscape(event: Event): void {
    if (event.defaultPrevented || document.querySelector('.dv-sheet') !== null) {
      return;
    }
    this.closed.emit();
  }

  /** Vai para a página do Livro: a barra fecha, para não reabrir sozinha quando se voltar à mesa. */
  protected openPage(): void {
    this.session.open.set(false);
  }
}
