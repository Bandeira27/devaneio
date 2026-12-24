import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { SHEET_LIMITS } from '@shared/game/campaign-edit';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { LinesField } from '../components/lines-field';
import { EditorStore } from '../editor.store';
import { GroupPage } from '../pages/group-page/group-page';

/**
 * A página da Ficha: para que servem os campos do personagem (cada um tem a sua página) e o kit com que todo personagem
 * nasce. É tudo dado da campanha: o sistema de regras não muda.
 */
@Component({
  selector: 'dv-sheet-section',
  imports: [DvButton, DvIcon, GroupPage, LinesField],
  templateUrl: './sheet-section.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'dv-stack' },
})
export class SheetSection {
  protected readonly store = inject(EditorStore);
  protected readonly limits = SHEET_LIMITS;

  /** As armas do sistema que ainda não estão no kit: entram pelo id, que é o que o motor confere ao atacar. */
  protected readonly weapons = computed(() => {
    const kit = this.store.campaign()?.starting_kit ?? [];
    return (this.store.rules()?.weapons ?? []).filter((w) => !kit.includes(w.id));
  });

  protected setKit(items: readonly string[]): void {
    this.store.update((c) => ({ ...c, starting_kit: [...items] }));
  }

  protected addWeapon(id: string): void {
    this.setKit([...(this.store.campaign()?.starting_kit ?? []), id]);
  }
}
