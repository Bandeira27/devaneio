import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { Beat } from '@contract/api_responses';
import { replaceAt } from '@shared/game/campaign-edit';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import type { SelectOption } from '@shared/ui/select/select';
import { CheckList } from '../components/check-list';
import { ConditionTree } from '../components/condition-tree';
import { asTree, fromTree } from '../components/rule-vocabulary';
import { ItemProblems } from '../components/item-problems';
import { LinesField } from '../components/lines-field';
import { NameIdFields } from '../components/name-id-fields';
import { EditorStore } from '../editor.store';

/**
 * Um marco da trama: o que precisa acontecer antes (requisitos), quando começa e quando termina sozinho (condições) e as
 * notas privadas. Marco sem condições só se move pelo anfitrião. O que o servidor disse dele aparece nele.
 */
@Component({
  selector: 'dv-beat-form',
  imports: [
    CheckList,
    ConditionTree,
    DvDisclosure,
    DvField,
    DvInput,
    ItemProblems,
    LinesField,
    NameIdFields,
  ],
  templateUrl: './beat-form.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'dv-stack' },
})
export class BeatForm {
  /** A posição na lista da campanha. */
  readonly position = input.required<number>();

  protected readonly store = inject(EditorStore);
  protected readonly item = computed(() => this.store.campaign()?.beats[this.position()]);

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
}
