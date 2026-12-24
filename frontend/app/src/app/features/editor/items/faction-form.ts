import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { Faction } from '@contract/api_responses';
import { replaceAt } from '@shared/game/campaign-edit';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { LinesField } from '../components/lines-field';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { IdField } from '../components/id-field';
import { NameField } from '../components/name-field';
import { EditorStore } from '../editor.store';

/**
 * Uma facção: um grupo com metas próprias, a que os NPCs podem pertencer.
 */
@Component({
  selector: 'dv-faction-form',
  imports: [DvDisclosure, DvField, DvInput, LinesField, NameField, IdField],
  templateUrl: './faction-form.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'dv-stack' },
})
export class FactionForm {
  /** A posição na lista da campanha. */
  readonly position = input.required<number>();

  protected readonly store = inject(EditorStore);
  protected readonly fieldValue = fieldValue;
  protected readonly item = computed(() => this.store.campaign()?.factions[this.position()]);

  protected setName(index: number, faction: Faction, name: string): void {
    this.store.rename('faction', faction.id, name, (c) => ({
      ...c,
      factions: replaceAt(c.factions, index, { ...faction, name }),
    }));
  }

  protected patch(index: number, faction: Faction, patch: Partial<Faction>): void {
    this.store.replaceIn('factions', index, { ...faction, ...patch });
  }
}
