import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
  type ElementRef,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiClient } from '@core/api/api-client';
import { messageOf } from '@core/api/api-failure';
import { SessionStore } from '@core/session/session-store';
import { Toasts } from '@shared/ui/toast/toasts';
import { firstValueFrom } from 'rxjs';
import { ConfirmSheet } from '@shared/ui/confirm/confirm-sheet';
import { Sheet } from '@shared/ui/sheet/sheet';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvNotice } from '@shared/ui/notice/notice';
import { DvField } from '@shared/ui/field/field';
import { DvInput } from '@shared/ui/field/input';
import { DvSheetFields, type SheetFieldChange } from '@shared/ui/sheet-fields/sheet-fields';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvOrnament } from '@shared/ui/ornament/ornament';
import { DvState } from '@shared/ui/state/state';
import { CharacterCard } from '../../components/character-card/character-card';
import { TableStore } from '../../table.store';

/**
 * A ficha do personagem de quem olha (`/mesa/:tableId/ficha`), em tela cheia, para ler com calma. Usa o `TableStore` do
 * quadro da mesa (`TableFrame`), então é a mesma ficha da mesa e voltar a ela não recarrega nada. Quem ainda não tem
 * personagem é levado a `/personagem`, onde ele nasce.
 *
 * Aqui também se edita o que o jogo deixa: o inventário (largar e guardar, cada passo vai ao servidor) e os campos da
 * ficha (um botão salva os que mudaram). Atributos só na criação. Com a mesa pausada ou encerrada a ficha só se lê.
 */
@Component({
  selector: 'dv-sheet-page',
  imports: [
    CharacterCard,
    DvButton,
    DvField,
    DvIcon,
    DvInput,
    DvNotice,
    DvOrnament,
    DvSheetFields,
    DvState,
    RouterLink,
  ],
  templateUrl: './sheet-page.html',
  styleUrl: './sheet-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SheetPage {
  /** O id da mesa, da rota `/mesa/:tableId/ficha`. */
  readonly tableId = input.required<string>();
  protected readonly store = inject(TableStore);
  protected readonly fieldValue = fieldValue;
  /** O que o jogador digitou nos campos e ainda não salvou, por campo. */
  protected readonly edits = signal<Record<string, string>>({});
  protected readonly newItem = signal('');
  /** Os valores que a tela mostra: o salvo, com o que está sendo digitado por cima. */
  protected readonly shown = computed<Record<string, string>>(() => ({
    ...this.store.character()?.sheet,
    ...this.edits(),
  }));
  /** Só os campos que de fato mudaram em relação ao que está salvo. */
  protected readonly changed = computed<Record<string, string>>(() => {
    const saved = this.store.character()?.sheet ?? {};
    return Object.fromEntries(
      Object.entries(this.edits()).filter(([id, value]) => value !== (saved[id] ?? '')),
    );
  });
  protected readonly dirty = computed(() => Object.keys(this.changed()).length > 0);
  /** Por que a edição está fechada (mesa pausada ou encerrada), ou vazio se está aberta. */
  protected readonly locked = computed(() => {
    const phase = this.store.phase();
    if (phase === 'ended') {
      return 'A partida foi encerrada: a ficha só pode ser lida.';
    }
    return phase === 'paused' && !this.store.isHost()
      ? 'A partida está pausada pelo anfitrião: a ficha só pode ser lida.'
      : '';
  });
  private readonly router = inject(Router);
  private readonly api = inject(ApiClient);
  private readonly sessions = inject(SessionStore);
  private readonly toasts = inject(Toasts);
  /** O assento é da conta (sem token de convidado): só assim a biblioteca da conta recebe o personagem. */
  protected readonly withAccount = computed(
    () => this.sessions.get(this.tableId())?.token === null,
  );
  protected readonly libraryBusy = signal(false);
  protected readonly libraryError = signal('');
  private readonly sheet = inject(Sheet);
  private readonly addInput = viewChild<ElementRef<HTMLInputElement>>('addInput');

  constructor() {
    effect(() => {
      if (this.store.state() === 'ready' && !this.store.character()) {
        void this.router.navigate(['/mesa', this.tableId(), 'personagem'], { replaceUrl: true });
      }
    });
  }

  /** O nome que se lê de um item: a arma do sistema pelo nome, o resto como está escrito. */
  protected nameOf(item: string): string {
    return this.store.rules()?.weapons.find((w) => w.id === item)?.name ?? item;
  }

  /** Copia o personagem para a biblioteca da conta; cada clique guarda uma cópia nova. */
  protected async saveToLibrary(): Promise<void> {
    const mine = this.store.character();
    if (!mine || this.libraryBusy()) {
      return;
    }
    this.libraryBusy.set(true);
    this.libraryError.set('');
    try {
      await firstValueFrom(
        this.api.saveCharacter({ table_id: this.tableId(), character_id: mine.id }),
      );
      this.toasts.show({ message: `Guardado na sua biblioteca: ${mine.name}.` });
    } catch (error) {
      this.libraryError.set(messageOf(error));
    } finally {
      this.libraryBusy.set(false);
    }
  }

  protected setField(change: SheetFieldChange): void {
    this.edits.update((all) => ({ ...all, [change.id]: change.value }));
  }

  protected async saveSheet(): Promise<void> {
    const mine = this.store.character();
    if (mine && this.dirty() && (await this.store.editSheet(mine.id, this.changed()))) {
      this.edits.set({});
    }
  }

  /**
   * Larga o item. Arma do sistema pede confirmação: o jogador não a recupera sozinho (só o kit, o anfitrião ou uma regra a
   * dão). Depois, o foco vai ao campo de guardar, porque o botão que o tinha saiu da tela.
   */
  protected async drop(index: number): Promise<void> {
    const mine = this.store.character();
    const item = mine?.inventory[index];
    if (!mine || item === undefined) {
      return;
    }
    const weapon = this.store.rules()?.weapons.find((w) => w.id === item);
    if (weapon !== undefined) {
      const ok = await this.sheet.open<boolean>(ConfirmSheet, {
        label: `Largar ${weapon.name}`,
        data: {
          title: `Largar ${weapon.name}?`,
          text: 'É uma arma do sistema: você não a pega de volta sozinho. Só o kit, o anfitrião ou uma regra da campanha a devolvem.',
          action: 'Largar',
        },
      });
      if (ok !== true) {
        return;
      }
    }
    const kept = mine.inventory.filter((_, i) => i !== index);
    if (await this.store.editInventory(mine.id, kept)) {
      this.addInput()?.nativeElement.focus({ preventScroll: true });
    }
  }

  protected async keep(): Promise<void> {
    const mine = this.store.character();
    const item = this.newItem().trim();
    if (
      mine &&
      item !== '' &&
      (await this.store.editInventory(mine.id, [...mine.inventory, item]))
    ) {
      this.newItem.set('');
    }
  }
}
