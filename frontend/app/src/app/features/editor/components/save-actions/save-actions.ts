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
  selector: 'dv-save-sheet',
  imports: [DvButton, DvIcon, DvSheetHead],
  templateUrl: './save-sheet.html',
  styleUrl: './save-sheet.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SaveSheet {
  /** Vivo: o que bloqueia pode mudar com a folha aberta (a conferência terminou). */
  protected readonly blocks = inject(SHEET_DATA) as Signal<SaveBlocks>;
  protected readonly ref = inject<SheetRef<SaveChoice>>(SheetRef);
}

/**
 * Salvar no topo do editor: a situação da campanha num selo e as duas ações, "Salvar rascunho" e "Finalizar campanha". Em tela
 * estreita, onde as duas não cabem na barra do pé, um só botão "Salvar" que abre uma folha com elas, cada uma explicada. Um
 * motivo em `blocks` bloqueia a ação e fica ligado ao botão; `busy` é finalizar em andamento.
 */
@Component({
  selector: 'dv-save-actions',
  imports: [DvBadge, DvButton, DvIcon],
  templateUrl: './save-actions.html',
  styleUrl: './save-actions.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SaveActions {
  readonly errors = input.required<number>();
  readonly dirty = input.required<boolean>();
  readonly busy = input(false);
  /** Onde o motivo de não finalizar já está à vista, para não o repetir ao leitor de tela; vazio, ele fica só para ele. */
  readonly reasonId = input('');
  /** Só para ler: a situação está na faixa da página. */
  readonly locked = input(false);
  /** Nunca foi finalizada: sem mudanças, não há situação a dizer. */
  readonly isNew = input(false);
  readonly blocks = input.required<SaveBlocks>();
  readonly picked = output<SaveChoice>();

  private readonly sheet = inject(Sheet);
  protected readonly errorText = computed(() =>
    this.errors() === 1 ? '1 erro' : `${this.errors()} erros`,
  );

  protected async choose(): Promise<void> {
    const choice = await this.sheet.open<SaveChoice>(SaveSheet, {
      label: 'Salvar',
      data: this.blocks,
    });
    if (choice) {
      this.picked.emit(choice);
    }
  }
}
