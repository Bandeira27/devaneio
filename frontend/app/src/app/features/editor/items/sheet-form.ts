import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { SheetField } from '@contract/api_responses';
import { SHEET_LIMITS, replaceAt, withSheetKind } from '@shared/game/campaign-edit';
import { SHEET_KINDS, SHEET_VISIBILITY, textLimit } from '@shared/game/sheet-text';
import { DvChoice } from '@shared/ui/choice/choice';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { LinesField } from '../components/lines-field';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { IdField } from '../components/id-field';
import { NameField } from '../components/name-field';
import { EditorStore } from '../editor.store';

/**
 * Um campo da ficha do personagem, que cada jogador preenche ao criar o seu (classe, história, alcunha): texto curto,
 * texto longo ou uma escolha entre opções, e quem lê o valor. Como o jogador o vê fica ao lado, na página.
 */
@Component({
  selector: 'dv-sheet-form',
  imports: [DvDisclosure, DvChoice, DvField, DvInput, LinesField, NameField, IdField],
  templateUrl: './sheet-form.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'dv-stack' },
})
export class SheetForm {
  /** A posição na lista da campanha. */
  readonly position = input.required<number>();

  protected readonly store = inject(EditorStore);
  protected readonly item = computed(() => this.store.campaign()?.sheet[this.position()]);
  protected readonly fieldValue = fieldValue;
  protected readonly limits = SHEET_LIMITS;
  protected readonly kinds = SHEET_KINDS;
  protected readonly visibility = SHEET_VISIBILITY;
  protected readonly textLimit = textLimit;

  /** O teto do tipo do campo (texto curto ou longo); numa escolha não há tamanho. */
  protected ceiling(field: SheetField): number | null {
    return field.kind === 'choice' ? null : SHEET_LIMITS[field.kind];
  }

  protected setName(field: SheetField, name: string): void {
    const position = this.position();
    this.store.rename('sheet', field.id, name, (c) => ({
      ...c,
      sheet: replaceAt(c.sheet, position, { ...field, name }),
    }));
  }

  protected patch(field: SheetField, patch: Partial<SheetField>): void {
    this.store.replaceIn('sheet', this.position(), { ...field, ...patch });
  }

  protected setKind(field: SheetField, kind: string): void {
    const found = SHEET_KINDS.find((k) => k.value === kind);
    if (found !== undefined) {
      this.store.replaceIn('sheet', this.position(), withSheetKind(field, found.value));
    }
  }

  protected setOptions(field: SheetField, options: readonly string[]): void {
    this.patch(field, { options: [...options] });
  }

  protected setVisibility(field: SheetField, value: string): void {
    const found = SHEET_VISIBILITY.find((v) => v.value === value);
    if (found !== undefined) {
      this.patch(field, { visible_to: found.value });
    }
  }

  /** O tamanho digitado; vazio ou inválido volta ao máximo do tipo. */
  protected setLength(field: SheetField, event: Event): void {
    const value = Number.parseInt(fieldValue(event), 10);
    this.patch(field, { max_length: Number.isInteger(value) && value > 0 ? value : null });
  }
}
