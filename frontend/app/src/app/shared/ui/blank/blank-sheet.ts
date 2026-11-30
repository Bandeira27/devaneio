import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { SHEET_DATA, SheetRef } from '../sheet/sheet';
import { DvSheetHead } from '../sheet/sheet-head';
import type { BlankOption } from './blank';

/** O que a folha de uma lacuna recebe: o título (o que se escolhe), as escolhas e a atual. */
export interface BlankSheetData {
  options: readonly BlankOption[];
  value: string;
  title?: string;
}

/**
 * As escolhas de uma lacuna numa folha do pé da tela (tela estreita): uma lista de botões grandes; tocar em um já
 * escolhe e fecha. A atual vem marcada (`aria-pressed`) e com o foco; a desabilitada mostra o motivo e não se escolhe.
 */
@Component({
  selector: 'dv-blank-sheet',
  imports: [DvSheetHead],
  templateUrl: './blank-sheet.html',
  styleUrl: './blank-sheet.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BlankSheet {
  protected readonly data = inject(SHEET_DATA) as BlankSheetData;
  protected readonly ref = inject<SheetRef<string>>(SheetRef);
}
