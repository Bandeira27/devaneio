import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import type { Npc } from '@contract/api_responses';
import { DvListEditor } from '@shared/ui/list-editor/list-editor';
import { EditorStore } from '../editor.store';
import { NpcForm } from '../items/npc-form';

/**
 * Os NPCs: quem são, onde começam, de que facção, como tratam o grupo (disposição), a arma, o valor inicial dos
 * recursos, a cena de morte, a conversa e as notas privadas.
 */
@Component({
  selector: 'dv-npcs-section',
  imports: [DvListEditor, NpcForm],
  templateUrl: './npcs-section.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NpcsSection {
  protected readonly store = inject(EditorStore);
  protected readonly nameOf = (npc: Npc): string => npc.name || npc.id;

  protected remove(index: number): void {
    const npc = this.store.campaign()?.npcs[index];
    if (npc === undefined) {
      return;
    }
    this.store.remove(
      'npc',
      npc.id,
      `NPC "${npc.name || npc.id}" removido. Os fatos que falavam dele ficam sem assunto.`,
    );
  }
}
