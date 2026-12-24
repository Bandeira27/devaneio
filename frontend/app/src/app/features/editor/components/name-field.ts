import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { EditorStore } from '../editor.store';

/** O nome de um item, o primeiro campo da ficha dele, com o erro do servidor. O identificador fica em `dv-id-field`. */
@Component({
  selector: 'dv-name-field',
  imports: [DvField, DvInput],
  templateUrl: './name-field.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NameField {
  readonly name = input.required<string>();
  /** O rótulo do campo ("Nome"; "Título" nos marcos). */
  readonly label = input('Nome');
  /** O campo do nome no JSON (`name`; `title` nos marcos), para achar o erro dele. */
  readonly field = input('name');
  /** O campo é uma caixa de várias linhas (o texto de um fato)? */
  readonly multiline = input(false);
  /** Onde o item está na campanha (`locations.2`), para achar os erros dele. */
  readonly path = input.required<string>();
  readonly nameChange = output<string>();

  protected readonly store = inject(EditorStore);
  protected readonly fieldValue = fieldValue;
}
