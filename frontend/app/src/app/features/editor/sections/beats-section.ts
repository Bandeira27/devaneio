import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DvListEditor } from '@shared/ui/list-editor/list-editor';
import type { Beat } from '@contract/api_responses';
import { EditorStore } from '../editor.store';
import { BeatForm } from '../items/beat-form';

/**
 * Os marcos da trama: o que precisa acontecer antes (requisitos), quando começam e quando terminam sozinhos (condições)
 * e as notas privadas. Marco sem condições só se move pelo anfitrião. O que o servidor disse de cada marco aparece nele.
 */
@Component({
  selector: 'dv-beats-section',
  imports: [BeatForm, DvListEditor],
  templateUrl: './beats-section.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BeatsSection {
  protected readonly store = inject(EditorStore);
  protected readonly nameOf = (beat: Beat): string => beat.title || beat.id;

  protected remove(index: number): void {
    const beat = this.store.campaign()?.beats[index];
    if (beat === undefined) {
      return;
    }
    this.store.remove(
      'beat',
      beat.id,
      `Marco "${beat.title || beat.id}" removido. Os marcos que exigiam este perdem o requisito. As condições que citavam este marco ficam sem marco, e o editor avisa.`,
    );
  }
}
