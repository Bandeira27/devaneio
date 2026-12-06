import { ChangeDetectionStrategy, Component, effect, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvOrnament } from '@shared/ui/ornament/ornament';
import { DvState } from '@shared/ui/state/state';
import { CharacterCard } from '../../components/character-card/character-card';
import { TableStore } from '../../table.store';

/**
 * A ficha do personagem de quem olha (`/mesa/:tableId/ficha`), em tela cheia, para ler com calma. Usa o `TableStore` do
 * quadro da mesa (`TableFrame`), então é a mesma ficha da mesa e voltar a ela não recarrega nada. Quem ainda não tem
 * personagem é levado a `/personagem`, onde ele nasce.
 */
@Component({
  selector: 'dv-sheet-page',
  imports: [CharacterCard, DvButton, DvIcon, DvOrnament, DvState, RouterLink],
  templateUrl: './sheet-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SheetPage {
  /** O id da mesa, da rota `/mesa/:tableId/ficha`. */
  readonly tableId = input.required<string>();
  protected readonly store = inject(TableStore);
  private readonly router = inject(Router);

  constructor() {
    effect(() => {
      if (this.store.state() === 'ready' && !this.store.character()) {
        void this.router.navigate(['/mesa', this.tableId(), 'personagem'], { replaceUrl: true });
      }
    });
  }
}
