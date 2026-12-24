import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import type { LoreEntry } from '@contract/api_responses';
import { DvListEditor } from '@shared/ui/list-editor/list-editor';
import { LORE_LIMITS } from '@shared/game/campaign-edit';
import { EditorStore } from '../editor.store';
import { LoreForm } from '../items/lore-form';

/**
 * A crônica: a história do mundo, em páginas que **todo jogador lê** no Livro. É o lugar de contar o que o grupo
 * pode saber desde o começo; o que é segredo vai em Fatos ou nas notas privadas. Cada página tem título e texto, com
 * tetos de tamanho (a crônica viaja inteira na resposta do Livro e no contexto do copiloto).
 */
@Component({
  selector: 'dv-lore-section',
  imports: [DvListEditor, LoreForm],
  templateUrl: './lore-section.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoreSection {
  protected readonly store = inject(EditorStore);
  protected readonly limits = LORE_LIMITS;
  protected readonly nameOf = (page: LoreEntry): string => page.title || page.id;

  protected remove(index: number): void {
    const page = this.store.campaign()?.lore[index];
    if (page === undefined) {
      return;
    }
    this.store.remove('lore', page.id, `Página "${this.nameOf(page)}" removida da crônica.`);
  }
}
