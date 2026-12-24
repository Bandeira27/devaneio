import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { Location } from '@contract/api_responses';
import { replaceAt } from '@shared/game/campaign-edit';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import type { SelectOption } from '@shared/ui/select/select';
import { CheckList } from '../components/check-list';
import { LinesField } from '../components/lines-field';
import { IdField } from '../components/id-field';
import { NameField } from '../components/name-field';
import { EditorStore } from '../editor.store';

/**
 * Um local: nome, descrição, para onde se vai a partir dele e as notas privadas.
 */
@Component({
  selector: 'dv-location-form',
  imports: [DvDisclosure, CheckList, DvField, DvInput, LinesField, NameField, IdField],
  templateUrl: './location-form.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'dv-stack' },
})
export class LocationForm {
  /** A posição na lista da campanha. */
  readonly position = input.required<number>();

  protected readonly store = inject(EditorStore);
  protected readonly fieldValue = fieldValue;
  protected readonly item = computed(() => this.store.campaign()?.locations[this.position()]);

  protected setName(index: number, location: Location, name: string): void {
    this.store.rename('location', location.id, name, (c) => ({
      ...c,
      locations: replaceAt(c.locations, index, { ...location, name }),
    }));
  }

  protected patch(index: number, location: Location, patch: Partial<Location>): void {
    this.store.replaceIn('locations', index, { ...location, ...patch });
  }

  /** Os outros locais, como opções de ligação. */
  protected others(locations: readonly Location[], own: string): SelectOption[] {
    return locations
      .filter((l) => l.id !== own)
      .map((l) => ({ value: l.id, label: l.name || l.id }));
  }
}
