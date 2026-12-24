import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { FactDef } from '@contract/api_responses';
import { replaceAt } from '@shared/game/campaign-edit';
import { DvSelect, type SelectOption } from '@shared/ui/select/select';
import { ConditionTree } from '../components/condition-tree';
import { asTree, fromTree } from '../components/rule-vocabulary';
import { ItemProblems } from '../components/item-problems';
import { NameIdFields } from '../components/name-id-fields';
import { EditorStore } from '../editor.store';

/**
 * Um fato: uma verdade da campanha que os jogadores ainda não conhecem. Pode falar de um item (local, NPC, facção ou
 * marco) e ser revelado sozinho quando as condições valem; sem condições, só o anfitrião o revela. Um fato escrito aqui
 * nunca chega ao jogador nem ao LLM antes de ser revelado.
 */
@Component({
  selector: 'dv-fact-form',
  imports: [ConditionTree, DvSelect, ItemProblems, NameIdFields],
  templateUrl: './fact-form.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'dv-stack' },
})
export class FactForm {
  /** A posição na lista da campanha. */
  readonly position = input.required<number>();

  protected readonly store = inject(EditorStore);
  protected readonly item = computed(() => this.store.campaign()?.facts[this.position()]);

  protected readonly asTree = asTree;
  protected readonly fromTree = fromTree;
  protected readonly choices = this.store.conditionChoices;
  protected readonly words = this.store.vocabulary;
  /** Os itens de que um fato pode falar, com o tipo no rótulo. */
  protected readonly subjects = computed<SelectOption[]>(() => {
    const c = this.store.campaign();
    const label = (kind: string, name: string, id: string): string => `${kind}: ${name || id}`;
    return [
      { value: '', label: '(nada em particular)' },
      ...(c?.locations ?? []).map((l) => ({ value: l.id, label: label('Local', l.name, l.id) })),
      ...(c?.npcs ?? []).map((n) => ({ value: n.id, label: label('NPC', n.name, n.id) })),
      ...(c?.factions ?? []).map((f) => ({ value: f.id, label: label('Facção', f.name, f.id) })),
      ...(c?.beats ?? []).map((b) => ({ value: b.id, label: label('Marco', b.title, b.id) })),
    ];
  });

  /** O texto do fato; o id acompanha as primeiras palavras enquanto o autor não o escreve. */
  protected setText(index: number, fact: FactDef, text: string): void {
    this.store.rename('fact', fact.id, text, (c) => ({
      ...c,
      facts: replaceAt(c.facts, index, { ...fact, text }),
    }));
  }

  protected patch(index: number, fact: FactDef, patch: Partial<FactDef>): void {
    this.store.replaceIn('facts', index, { ...fact, ...patch });
  }
}
