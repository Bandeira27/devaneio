import {
  ChangeDetectionStrategy,
  Component,
  type Signal,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { SHEET_DATA, Sheet, SheetRef } from '@shared/ui/sheet/sheet';
import { DvSheetHead } from '@shared/ui/sheet/sheet-head';

/** O que a pessoa pode fazer com o que escreveu. */
export type SaveChoice = 'draft' | 'finish';

/** O que as duas ações precisam saber: o que as bloqueia, em palavras, ou `''`. */
export interface SaveBlocks {
  draft: string;
  finish: string;
}

/** A folha "Salvar" do celular: as duas ações, cada uma com o que ela faz. Devolve a escolhida. */
@Component({
  selector: 'dv-demo-save-sheet',
  imports: [DvButton, DvIcon, DvSheetHead],
  templateUrl: './save-sheet.html',
  styleUrl: './save-sheet.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DemoSaveSheet {
  /** Vivo: o que bloqueia pode mudar com a folha aberta (a conferência terminou). */
  protected readonly blocks = inject(SHEET_DATA) as Signal<SaveBlocks>;
  protected readonly ref = inject<SheetRef<SaveChoice>>(SheetRef);
}

/**
 * Protótipo (#199) de salvar no topo do editor. Em tela larga, "Salvar rascunho" e "Finalizar campanha" lado a lado; em tela
 * estreita, onde os dois não cabem na barra do pé, um só botão "Salvar" que abre uma folha com os dois.
 */
@Component({
  selector: 'dv-demo-save-actions',
  imports: [DvBadge, DvButton, DvIcon],
  templateUrl: './save-actions.html',
  styleUrl: './save-actions.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DemoSaveActions {
  readonly errors = input.required<number>();
  readonly dirty = input.required<boolean>();
  /** Nunca foi finalizada: sem mudanças, não há situação a dizer. */
  readonly isNew = input(false);
  readonly blocks = input.required<SaveBlocks>();
  readonly picked = output<SaveChoice>();

  private readonly sheet = inject(Sheet);
  protected readonly errorText = computed(() =>
    this.errors() === 1 ? '1 erro' : `${this.errors()} erros`,
  );

  protected async choose(): Promise<void> {
    const choice = await this.sheet.open<SaveChoice>(DemoSaveSheet, {
      label: 'Salvar',
      data: this.blocks,
    });
    if (choice) {
      this.picked.emit(choice);
    }
  }
}
