import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvOrnament } from '@shared/ui/ornament/ornament';
import { DvState } from '@shared/ui/state/state';
import { BookContent } from '../../components/book-content/book-content';
import { TableStore } from '../../table.store';

/**
 * A página do Livro de uma mesa (`/mesa/:tableId/livro`): a mesma consulta que a barra da mesa, em tela cheia, para
 * ler com calma (a crônica, a lista de NPCs) e para guardar o endereço. Usa o `TableStore` do quadro da mesa
 * (`TableFrame`), então o que o grupo já conheceu é o mesmo da mesa e voltar a ela não recarrega nada.
 */
@Component({
  selector: 'dv-book-page',
  imports: [BookContent, DvButton, DvIcon, DvOrnament, DvState, RouterLink],
  templateUrl: './book-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookPage {
  /** O id da mesa, da rota `/mesa/:tableId/livro`. */
  readonly tableId = input.required<string>();
  protected readonly store = inject(TableStore);
}
