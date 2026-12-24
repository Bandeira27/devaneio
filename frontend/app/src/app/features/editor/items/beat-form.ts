import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { Beat } from '@contract/api_responses';
import { replaceAt } from '@shared/game/campaign-edit';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import type { SelectOption } from '@shared/ui/select/select';
import { CheckList } from '../components/check-list';
import { Script } from '../components/script/script';
import { conditionsOf } from '../components/rule-vocabulary';
import { ItemProblems } from '../components/item-problems';
import { LinesField } from '../components/lines-field';
import { IdField } from '../components/id-field';
import { NameField } from '../components/name-field';
import { EditorStore } from '../editor.store';

/**
 * Um marco da trama: o que precisa acontecer antes (requisitos), quando começa e quando termina sozinho (condições) e as
 * notas privadas. Marco sem condições só se move pelo anfitrião. O que o servidor disse dele aparece nele.
 */
@Component({
  selector: 'dv-beat-form',
  imports: [
    CheckList,
    Script,
    DvDisclosure,
    DvField,
    DvInput,
    ItemProblems,
    LinesField,
    NameField,
    IdField,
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

  protected readonly conditionsOf = conditionsOf;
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
