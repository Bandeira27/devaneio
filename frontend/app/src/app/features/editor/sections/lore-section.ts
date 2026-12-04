import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import type { LoreEntry } from '@contract/api_responses';
import { LORE_LIMITS, replaceAt } from '@shared/game/campaign-edit';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvListEditor } from '@shared/ui/list-editor/list-editor';
import { NameIdFields } from '../components/name-id-fields';
import { EditorStore } from '../editor.store';

/**
 * A crônica: a história do mundo, em páginas que **todo jogador lê** no Livro. É o lugar de contar o que o grupo
 * pode saber desde o começo; o que é segredo vai em Fatos ou nas notas privadas. Cada página tem título e texto, com
 * tetos de tamanho (a crônica viaja inteira na resposta do Livro e no contexto do copiloto).
 */
@Component({
  selector: 'dv-lore-section',
  imports: [DvField, DvInput, DvListEditor, NameIdFields],
  templateUrl: './lore-section.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoreSection {
  protected readonly store = inject(EditorStore);
  protected readonly fieldValue = fieldValue;
  protected readonly limits = LORE_LIMITS;
  protected readonly nameOf = (page: LoreEntry): string => page.title || page.id;

  /** O título da página; o id acompanha o título enquanto o autor não o escreve. */
  protected setTitle(index: number, page: LoreEntry, title: string): void {
    this.store.rename('lore', page.id, title, (c) => ({
      ...c,
      lore: replaceAt(c.lore, index, { ...page, title }),
    }));
  }

  protected setText(index: number, page: LoreEntry, text: string): void {
    this.store.replaceIn('lore', index, { ...page, text });
  }

  protected remove(index: number): void {
    const page = this.store.campaign()?.lore[index];
    if (page === undefined) {
      return;
    }
    this.store.remove('lore', page.id, `Página "${this.nameOf(page)}" removida da crônica.`);
  }
}
