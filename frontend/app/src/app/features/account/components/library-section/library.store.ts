import { Injectable, computed, inject, signal } from '@angular/core';
import type { LibraryCharacterView } from '@contract/api_responses';
import { ApiClient } from '@core/api/api-client';
import { messageOf } from '@core/api/api-failure';
import { ConfirmSheet } from '@shared/ui/confirm/confirm-sheet';
import { Sheet } from '@shared/ui/sheet/sheet';
import { Toasts } from '@shared/ui/toast/toasts';
import { firstValueFrom } from 'rxjs';

/** Quantos personagens a lista mostra antes de "ver todos". */
export const VISIBLE_CHARACTERS = 6;

/**
 * Os personagens da biblioteca da conta: ler, editar (nome e inventário) e apagar a cópia. A biblioteca é uma cópia:
 * apagar ou editar aqui nunca mexe numa mesa.
 */
@Injectable()
export class LibraryStore {
  private readonly api = inject(ApiClient);
  private readonly sheet = inject(Sheet);
  private readonly toasts = inject(Toasts);

  /** `null` enquanto carrega. */
  readonly list = signal<LibraryCharacterView[] | null>(null);
  readonly error = signal('');
  readonly acting = signal<string | null>(null);
  readonly showAll = signal(false);
  readonly shown = computed(() => {
    const all = this.list() ?? [];
    return this.showAll() ? all : all.slice(0, VISIBLE_CHARACTERS);
  });
  readonly hidden = computed(() => (this.list()?.length ?? 0) - this.shown().length);

  async load(keepError = false): Promise<void> {
    if (!keepError) {
      this.error.set('');
    }
    try {
      this.list.set(await firstValueFrom(this.api.myCharacters()));
    } catch (error) {
      this.error.set(messageOf(error));
    }
  }

  /** Grava a edição; devolve o motivo da recusa (para a folha mostrar) ou `''` se deu certo. */
  async save(character: LibraryCharacterView, name: string, inventory: string[]): Promise<string> {
    try {
      const saved = await firstValueFrom(
        this.api.editLibraryCharacter(character.id, { name, sheet: character.sheet, inventory }),
      );
      this.list.update((all) => (all ?? []).map((one) => (one.id === saved.id ? saved : one)));
      this.error.set('');
      this.toasts.show({ message: `Atualizado na biblioteca: ${saved.name}.` });
      return '';
    } catch (error) {
      return messageOf(error);
    }
  }

  /** Apaga só a cópia, depois de confirmar; as mesas onde o personagem já foi usado não mudam. */
  async remove(character: LibraryCharacterView): Promise<boolean> {
    const confirmed = await this.sheet.open<boolean>(ConfirmSheet, {
      label: 'Apagar da biblioteca',
      data: {
        title: `Apagar ${character.name} da biblioteca?`,
        text: 'Só a cópia guardada é apagada. Mesas em que esse personagem já joga não mudam.',
        action: 'Apagar',
      },
    });
    if (confirmed !== true) {
      return false;
    }
    this.acting.set(character.id);
    try {
      await firstValueFrom(this.api.deleteLibraryCharacter(character.id));
      this.list.update((all) => (all ?? []).filter((one) => one.id !== character.id));
      this.error.set('');
      this.toasts.show({ message: `Apagado da biblioteca: ${character.name}.` });
      return true;
    } catch (error) {
      this.error.set(messageOf(error));
      await this.load(true);
      return false;
    } finally {
      this.acting.set(null);
    }
  }
}
