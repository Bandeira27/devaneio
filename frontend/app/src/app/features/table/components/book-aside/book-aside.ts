import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  output,
  untracked,
} from '@angular/core';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvState } from '@shared/ui/state/state';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';
import { BookPanel } from '../../host/book-panel';
import { TableStore } from '../../table.store';

/**
 * O Livro do jogador: uma barra à direita que **flutua sobre a mesa** (o mesmo comportamento e o mesmo visual do painel
 * do anfitrião: sem empurrar nada, a cena à vista, tela cheia no celular, `Esc` fecha menos com uma folha aberta). Lê o
 * Livro do grupo ao abrir e de novo a cada revisão da mesa enquanto estiver aberto. Estados: lendo pela primeira vez,
 * falha (com "Tentar de novo") e o Livro. O foco entra pelo título ao abrir e volta ao botão da mesa ao fechar (quem o
 * abre cuida disso).
 *
 * Entrada: nenhuma. Saída: `closed`, quando a pessoa pede para fechar (botão ou `Esc`).
 */
@Component({
  selector: 'dv-book-aside',
  imports: [DvTooltip, DvButton, DvIcon, DvState, BookPanel],
  templateUrl: './book-aside.html',
  styleUrl: '../../host/host-aside.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'onEscape($event)' },
})
export class BookAside {
  protected readonly store = inject(TableStore);
  /** A pessoa pediu para fechar o Livro. */
  readonly closed = output();

  /** A revisão da mesa: o efeito só roda quando ela muda de fato, não a cada leitura da mesa. */
  private readonly revision = computed(() => this.store.table()?.revision);

  constructor() {
    effect(() => {
      if (this.revision() === undefined) {
        return;
      }
      untracked(() => void this.store.loadBook());
    });
  }

  protected onEscape(event: Event): void {
    if (event.defaultPrevented || document.querySelector('.dv-sheet') !== null) {
      return;
    }
    this.closed.emit();
  }
}
