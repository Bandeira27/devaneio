import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { EditorStore } from '../../editor.store';

/** O que se pode escrever numa quantia do roteiro (número, dado ou conta) e de quem são os atributos que ela cita. */
@Component({
  selector: 'dv-amount-note',
  templateUrl: './amount-note.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AmountNote {
  private readonly store = inject(EditorStore);
  protected readonly names = computed(() =>
    (this.store.vocabulary()?.formulaNames ?? []).map((n) => n.name),
  );
}
