import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { Beat } from '@contract/api_responses';
import { replaceAt } from '@shared/game/campaign-edit';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvListEditor } from '@shared/ui/list-editor/list-editor';
import type { SelectOption } from '@shared/ui/select/select';
import { CheckList } from '../components/check-list';
import { ConditionTree } from '../components/condition-tree';
import { asTree, fromTree } from '../components/rule-vocabulary';
import { ItemProblems } from '../components/item-problems';
import { LinesField } from '../components/lines-field';
import { NameIdFields } from '../components/name-id-fields';
import { EditorStore } from '../editor.store';

/**
 * Os marcos da trama: o que precisa acontecer antes (requisitos), quando começam e quando terminam sozinhos (condições)
 * e as notas privadas. Marco sem condições só se move pelo anfitrião. O que o servidor disse de cada marco aparece nele.
 */
@Component({
  selector: 'dv-beats-section',
  imports: [
    CheckList,
    ConditionTree,
    DvDisclosure,
    DvField,
    DvInput,
    DvListEditor,
    ItemProblems,
    LinesField,
    NameIdFields,
  ],
  templateUrl: './beats-section.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BeatsSection {
  protected readonly store = inject(EditorStore);

  protected readonly asTree = asTree;
  protected readonly fromTree = fromTree;
  protected readonly choices = this.store.conditionChoices;
  protected readonly words = this.store.vocabulary;
  /** As palavras para as condições de um marco: sem ele mesmo entre os marcos (um marco não depende de si). */
  private readonly perBeat = computed(() => {
    const words = this.words();
    const beats = this.store.campaign()?.beats ?? [];
    return new Map(
      beats.map((b) => [
        b.id,
        words === null ? null : { ...words, beats: words.beats.filter((o) => o.value !== b.id) },
      ]),
    );
  });

  protected vocabularyFor(beatId: string) {
    return this.perBeat().get(beatId) ?? this.words();
  }
  protected readonly fieldValue = fieldValue;
  protected readonly nameOf = (beat: Beat): string => beat.title || beat.id;

  protected setTitle(index: number, beat: Beat, title: string): void {
    this.store.rename('beat', beat.id, title, (c) => ({
      ...c,
      beats: replaceAt(c.beats, index, { ...beat, title }),
    }));
  }

  protected patch(index: number, beat: Beat, patch: Partial<Beat>): void {
    this.store.replaceIn('beats', index, { ...beat, ...patch });
  }

  /** Os outros marcos, como opções de requisito. */
  protected others(beats: readonly Beat[], own: string): SelectOption[] {
    return beats.filter((b) => b.id !== own).map((b) => ({ value: b.id, label: b.title || b.id }));
  }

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
