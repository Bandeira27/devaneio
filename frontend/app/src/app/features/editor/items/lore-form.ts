import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { LoreEntry } from '@contract/api_responses';
import { LORE_LIMITS, replaceAt } from '@shared/game/campaign-edit';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { IdField } from '../components/id-field';
import { NameField } from '../components/name-field';
import { EditorStore } from '../editor.store';

/**
 * Uma página da crônica, a história do mundo que **todo jogador lê** no Livro: título e texto, com tetos de tamanho (a
 * crônica viaja inteira na resposta do Livro e no contexto do copiloto). Segredo vai em Fatos ou nas notas privadas.
 */
@Component({
  selector: 'dv-lore-form',
  imports: [DvDisclosure, DvField, DvInput, NameField, IdField],
  templateUrl: './lore-form.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'dv-stack' },
})
export class LoreForm {
  /** A posição na lista da campanha. */
  readonly position = input.required<number>();

  protected readonly store = inject(EditorStore);
  protected readonly fieldValue = fieldValue;
  protected readonly limits = LORE_LIMITS;
  protected readonly item = computed(() => this.store.campaign()?.lore[this.position()]);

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
}
