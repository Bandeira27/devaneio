import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import type { Location } from '@contract/api_responses';
import { DvListEditor } from '@shared/ui/list-editor/list-editor';
import { EditorStore } from '../editor.store';
import { LocationForm } from '../items/location-form';

/** Os locais da campanha: nome, descrição, para onde se vai a partir de cada um e as notas privadas. */
@Component({
  selector: 'dv-locations-section',
  imports: [DvListEditor, LocationForm],
  templateUrl: './locations-section.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LocationsSection {
  protected readonly store = inject(EditorStore);
  protected readonly nameOf = (location: Location): string => location.name || location.id;

  protected remove(index: number): void {
    const location = this.store.campaign()?.locations[index];
    if (location === undefined) {
      return;
    }
    this.store.remove(
      'location',
      location.id,
      `Local "${location.name || location.id}" removido. As ligações para ele somem e os NPCs que estavam nele ficam sem local.`,
    );
  }
}
