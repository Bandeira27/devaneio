import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { Beat } from '@contract/api_responses';
import { replaceAt } from '@shared/game/campaign-edit';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { commaList } from '@shared/game/sheet-text';
import { Script } from '../components/script/script';
import { conditionsOf } from '../components/rule-vocabulary';
import { ItemProblems } from '../components/item-problems';
import { LinesField } from '../components/lines-field';
import { IdField } from '../components/id-field';
import { NameField } from '../components/name-field';
import { EditorStore } from '../editor.store';

/**
 * Um marco da trama: o que precisa acontecer antes (requisitos), quando começa e quando termina sozinho (condições) e as
 * notas privadas. Sem condição para terminar, só o anfitrião o conclui. O que vem antes e depois se liga ao lado, em Ligações. O que o servidor disse dele aparece nele.
 */
@Component({
  selector: 'dv-beat-form',
  imports: [Script, DvDisclosure, DvField, DvInput, ItemProblems, LinesField, NameField, IdField],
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

  /** O que vale sem condição nenhuma: os marcos de antes bastam e, sem eles, ele já começa com a partida. */
  protected startsAlone(beat: Beat): string {
    const beats = this.store.campaign()?.beats ?? [];
    const before = beats.filter((b) => beat.requires.includes(b.id)).map((b) => `«${b.title}»`);
    return before.length === 0 ? 'junto com a partida' : `depois de ${commaList(before)}`;
  }
}
