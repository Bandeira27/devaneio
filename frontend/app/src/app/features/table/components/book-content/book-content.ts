import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  untracked,
} from '@angular/core';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvState } from '@shared/ui/state/state';
import { BookPanel } from '../../host/book-panel';
import { TableStore } from '../../table.store';

/**
 * O que o Livro mostra, em qualquer lugar onde ele mora (a barra da mesa e a página própria): o Livro, ou o motivo de
 * ainda não haver um. O jogador lê o Livro do grupo no servidor, ao abrir e de novo a cada revisão da mesa; o
 * anfitrião o monta da campanha e do estado que já tem (nenhuma leitura). Estados: lendo pela primeira vez, falha
 * (com "Tentar de novo") e, se uma releitura falhar com o Livro já na tela, um aviso de que ele pode estar velho.
 */
@Component({
  selector: 'dv-book-content',
  imports: [DvButton, DvIcon, DvState, BookPanel],
  templateUrl: './book-content.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookContent {
  protected readonly store = inject(TableStore);

  /** A revisão da mesa: o efeito só roda quando ela muda de fato, não a cada leitura da mesa. */
  private readonly revision = computed(() => this.store.table()?.revision);

  constructor() {
    effect(() => {
      if (this.revision() === undefined || this.store.isHost()) {
        return;
      }
      untracked(() => void this.store.loadBook());
    });
  }
}
