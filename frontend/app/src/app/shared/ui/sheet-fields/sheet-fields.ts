import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { SheetField } from '@contract/api_responses';
import { textLimit } from '../../game/sheet-text';
import { DvField } from '../field/field';
import { fieldValue } from '../field/field-value';
import { DvInput } from '../field/input';
import { DvSelect, type SelectOption } from '../select/select';

/** Uma mudança num campo da ficha: qual e o valor novo (`''` limpa o campo). */
export interface SheetFieldChange {
  id: string;
  value: string;
}

/**
 * Os campos da ficha que o autor definiu, para o jogador preencher: texto curto numa linha, texto longo em área e
 * escolha num `dv-select`. Não guarda nada: mostra `values` e avisa cada mudança, e quem o usa decide quando salvar.
 * O tamanho máximo vai no próprio campo; quem confere de verdade é o servidor.
 */
@Component({
  selector: 'dv-sheet-fields',
  imports: [DvField, DvInput, DvSelect],
  templateUrl: './sheet-fields.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DvSheetFields {
  readonly fields = input.required<readonly SheetField[]>();
  readonly values = input.required<Readonly<Record<string, string>>>();
  /** Edição bloqueada (mesa pausada ou encerrada): os campos aparecem, mas não mudam. */
  readonly disabled = input(false);
  readonly valueChange = output<SheetFieldChange>();
  protected readonly fieldValue = fieldValue;
  protected readonly textLimit = textLimit;
  protected choices(field: SheetField): SelectOption[] {
    return [
      { value: '', label: '(nenhuma)' },
      ...field.options.map((o) => ({ value: o, label: o })),
    ];
  }

  protected hint(field: SheetField): string {
    const parts = [field.description];
    if (field.visible_to !== 'all') {
      parts.push('Só você e o anfitrião leem este campo.');
    }
    return parts.filter((p) => p !== '').join(' ');
  }
}
