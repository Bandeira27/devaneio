import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DvListEditor } from '@shared/ui/list-editor/list-editor';
import type { FactDef } from '@contract/api_responses';
import { EditorStore } from '../editor.store';
import { FactForm } from '../items/fact-form';

const SHORT = 40;

/**
 * Os fatos: verdades da campanha que os jogadores ainda não conhecem. Cada um pode falar de um item (local, NPC,
 * facção ou marco) e ser revelado sozinho quando as condições valem; sem condições, só o anfitrião o revela. Um fato
 * escrito aqui nunca chega ao jogador nem ao LLM antes de ser revelado.
 */
@Component({
  selector: 'dv-facts-section',
  imports: [DvListEditor, FactForm],
  templateUrl: './facts-section.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FactsSection {
  protected readonly store = inject(EditorStore);
  protected readonly nameOf = (fact: FactDef): string =>
    fact.text.length > SHORT ? `${fact.text.slice(0, SHORT)}…` : fact.text || fact.id;

  protected remove(index: number): void {
    const fact = this.store.campaign()?.facts[index];
    if (fact === undefined) {
      return;
    }
    this.store.remove(
      'fact',
      fact.id,
      `Fato "${this.nameOf(fact)}" removido. Ele deixa de existir na campanha.`,
    );
  }
}
