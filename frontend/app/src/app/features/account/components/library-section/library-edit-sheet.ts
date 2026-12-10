import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import type { LibraryCharacterView } from '@contract/api_responses';
import { DvButton } from '@shared/ui/button/button';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvNotice } from '@shared/ui/notice/notice';
import { ConfirmSheet } from '@shared/ui/confirm/confirm-sheet';
import { SHEET_DATA, Sheet, SheetRef } from '@shared/ui/sheet/sheet';
import { DvSheetFoot } from '@shared/ui/sheet/sheet-foot';
import { DvSheetHead } from '@shared/ui/sheet/sheet-head';

/** O que a folha de edição recebe: a cópia e quem grava (devolve o motivo da recusa, ou `''`). */
export interface LibraryEditData {
  character: LibraryCharacterView;
  save: (name: string, inventory: string[]) => Promise<string>;
}

/**
 * Edita uma cópia da biblioteca: o nome e o inventário (um item por linha). Atributos e textos da ficha não mudam
 * aqui: ficam como foram guardados. Fecha ao gravar; se o servidor recusa, o motivo aparece na própria folha.
 */
@Component({
  selector: 'dv-library-edit-sheet',
  imports: [DvButton, DvField, DvInput, DvNotice, DvSheetHead, DvSheetFoot],
  templateUrl: './library-edit-sheet.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LibraryEditSheet {
  protected readonly data = inject(SHEET_DATA) as LibraryEditData;
  protected readonly ref = inject<SheetRef<boolean>>(SheetRef);
  protected readonly fieldValue = fieldValue;
  protected readonly name = signal(this.data.character.name);
  protected readonly items = signal(this.data.character.inventory.join('\n'));
  protected readonly error = signal('');
  protected readonly saving = signal(false);
  private readonly sheet = inject(Sheet);

  /** "Voltar": se nome ou inventário mudaram, confirma antes de descartar o que foi digitado. */
  protected async leave(): Promise<void> {
    const changed =
      this.name().trim() !== this.data.character.name ||
      this.items().trim() !== this.data.character.inventory.join('\n');
    if (changed) {
      const discard = await this.sheet.open<boolean>(ConfirmSheet, {
        label: 'Descartar alterações',
        data: {
          title: 'Descartar as alterações?',
          text: 'O que você mudou nesta cópia ainda não foi salvo e será perdido.',
          action: 'Descartar',
          cancel: 'Continuar editando',
        },
      });
      if (discard !== true) {
        return;
      }
    }
    this.ref.close();
  }

  protected async submit(): Promise<void> {
    if (this.saving()) {
      return;
    }
    this.saving.set(true);
    this.error.set('');
    const inventory = this.items()
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
    const refusal = await this.data.save(this.name().trim(), inventory);
    this.saving.set(false);
    if (refusal === '') {
      this.ref.close(true);
    } else {
      this.error.set(refusal);
    }
  }
}
