import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import type { Faction } from '@contract/api_responses';
import { DvListEditor } from '@shared/ui/list-editor/list-editor';
import { EditorStore } from '../editor.store';
import { FactionForm } from '../items/faction-form';

/** As facções: grupos com metas próprias, a que os NPCs podem pertencer. */
@Component({
  selector: 'dv-factions-section',
  imports: [DvListEditor, FactionForm],
  templateUrl: './factions-section.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FactionsSection {
  protected readonly store = inject(EditorStore);
  protected readonly nameOf = (faction: Faction): string => faction.name || faction.id;

  protected remove(index: number): void {
    const faction = this.store.campaign()?.factions[index];
    if (faction === undefined) {
      return;
    }
    this.store.remove(
      'faction',
      faction.id,
      `Facção "${faction.name || faction.id}" removido. Os NPCs que pertenciam a ela ficam sem facção.`,
    );
  }
}
