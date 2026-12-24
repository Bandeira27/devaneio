import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { Piece } from '@shared/game/script';
import { suggest, type SuggestContext } from '@shared/game/script-suggest';
import { DvSuggest, type SuggestOption } from '@shared/ui/suggest/suggest';

/** A linha em branco do roteiro: o que se escreve vira a linha pronta, entre as que valem ali (`script-suggest.ts`). */
@Component({
  selector: 'dv-script-entry',
  imports: [DvSuggest],
  templateUrl: './script-entry.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScriptEntry {
  readonly context = input.required<SuggestContext>();
  readonly picked = output<Piece>();
  /** Desistiu; `true` se foi pelo teclado (o foco volta à linha de cima). */
  readonly cancelled = output<boolean>();

  protected readonly lines = computed(() => {
    const context = this.context();
    return (query: string): SuggestOption<Piece>[] =>
      suggest(context, query).map(({ label, reason, piece }) => ({ label, reason, value: piece }));
  });
}
