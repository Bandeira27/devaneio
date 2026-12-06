import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { SheetField } from '@contract/api_responses';
import { SHEET_LIMITS, replaceAt, withSheetKind } from '@shared/game/campaign-edit';
import { SHEET_KINDS, SHEET_VISIBILITY, textLimit } from '@shared/game/sheet-text';
import { DvButton } from '@shared/ui/button/button';
import { DvChoice } from '@shared/ui/choice/choice';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvListEditor } from '@shared/ui/list-editor/list-editor';
import { LinesField } from '../components/lines-field';
import { NameIdFields } from '../components/name-id-fields';
import { EditorStore } from '../editor.store';

/**
 * A ficha do personagem: os campos que cada jogador preenche além dos atributos e recursos do sistema (classe, história,
 * alcunha) e o kit com que todo personagem nasce. É tudo dado da campanha: o sistema de regras não muda. Cada campo é
 * texto curto, texto longo ou uma escolha entre opções, e diz quem lê o valor.
 */
@Component({
  selector: 'dv-sheet-section',
  imports: [DvButton, DvChoice, DvField, DvIcon, DvInput, DvListEditor, LinesField, NameIdFields],
  templateUrl: './sheet-section.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SheetSection {
  protected readonly store = inject(EditorStore);
  protected readonly fieldValue = fieldValue;
  protected readonly limits = SHEET_LIMITS;
  protected readonly kinds = SHEET_KINDS;
  protected readonly visibility = SHEET_VISIBILITY;
  protected readonly textLimit = textLimit;
  protected readonly nameOf = (field: SheetField): string => field.name || field.id;

  /** As armas do sistema escolhido: entram no kit pelo id, que é o que o motor confere ao atacar. */
  protected readonly weapons = computed(() => this.store.rules()?.weapons ?? []);

  /** O teto do tipo do campo (texto curto ou longo); numa escolha não há tamanho. */
  protected ceiling(field: SheetField): number | null {
    return field.kind === 'choice' ? null : SHEET_LIMITS[field.kind];
  }

  protected setName(index: number, field: SheetField, name: string): void {
    this.store.rename('sheet', field.id, name, (c) => ({
      ...c,
      sheet: replaceAt(c.sheet, index, { ...field, name }),
    }));
  }

  protected patch(index: number, field: SheetField, patch: Partial<SheetField>): void {
    this.store.replaceIn('sheet', index, { ...field, ...patch });
  }

  protected setKind(index: number, field: SheetField, kind: string): void {
    const found = SHEET_KINDS.find((k) => k.value === kind);
    if (found !== undefined) {
      this.store.replaceIn('sheet', index, withSheetKind(field, found.value));
    }
  }

  protected setOptions(index: number, field: SheetField, options: readonly string[]): void {
    this.patch(index, field, { options: [...options] });
  }

  protected setVisibility(index: number, field: SheetField, value: string): void {
    const found = SHEET_VISIBILITY.find((v) => v.value === value);
    if (found !== undefined) {
      this.patch(index, field, { visible_to: found.value });
    }
  }

  /** O tamanho digitado; vazio ou inválido volta ao máximo do tipo. */
  protected setLength(index: number, field: SheetField, event: Event): void {
    const value = Number.parseInt(fieldValue(event), 10);
    this.patch(index, field, { max_length: Number.isInteger(value) && value > 0 ? value : null });
  }

  protected remove(index: number): void {
    const field = this.store.campaign()?.sheet[index];
    if (field !== undefined) {
      this.store.remove('sheet', field.id, `Campo "${this.nameOf(field)}" removido da ficha.`);
    }
  }

  protected setKit(items: readonly string[]): void {
    this.store.update((c) => ({ ...c, starting_kit: [...items] }));
  }

  /** Põe a arma no kit pelo id (uma vez só). */
  protected addWeapon(id: string): void {
    const kit = this.store.campaign()?.starting_kit ?? [];
    if (!kit.includes(id)) {
      this.setKit([...kit, id]);
    }
  }
}
