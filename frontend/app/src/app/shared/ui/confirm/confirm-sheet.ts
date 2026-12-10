import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DvButton } from '../button/button';
import { SHEET_DATA, SheetRef } from '../sheet/sheet';
import { DvSheetHead } from '../sheet/sheet-head';
import { DvSheetFoot } from '../sheet/sheet-foot';

/** O que a folha de confirmar recebe: o título, o que vai acontecer e o texto do botão de confirmar. */
export interface ConfirmSheetData {
  title: string;
  text: string;
  action: string;
  /** O texto do botão que desiste; sem ele, "Voltar". Muda quando a confirmação abre sobre outra folha. */
  cancel?: string;
}

/**
 * Confirma uma ação que não tem volta ou mexe com muita coisa (fim do turno, revelar um fato, descartar alterações).
 * Devolve `true` ao confirmar e nada ao fechar ou voltar. O foco abre no texto, não no botão de confirmar: um Enter
 * sem querer não confirma.
 */
@Component({
  selector: 'dv-confirm-sheet',
  imports: [DvSheetHead, DvSheetFoot, DvButton],
  templateUrl: './confirm-sheet.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConfirmSheet {
  protected readonly data = inject(SHEET_DATA) as ConfirmSheetData;
  protected readonly ref = inject<SheetRef<boolean>>(SheetRef);
  protected readonly cancel = this.data.cancel ?? 'Voltar';
}
