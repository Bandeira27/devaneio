import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { EditorStore } from '../../editor.store';

/**
 * "Como o jogo lê" uma regra ou uma ação: a frase que o servidor disse na última conferência ou, sem ela, por que não
 * aparece (faltam partes, a conferência está a caminho ou falhou). Muda sozinha, e o leitor de tela a anuncia.
 */
@Component({
  selector: 'dv-game-reading',
  templateUrl: './game-reading.html',
  styleUrl: './game-reading.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-live': 'polite' },
})
export class GameReading {
  readonly kind = input.required<'rule' | 'action'>();
  readonly id = input.required<string>();

  private readonly store = inject(EditorStore);
  protected readonly text = computed(() => {
    const rule = this.kind() === 'rule';
    const said = rule ? this.store.phraseOf(this.id()) : this.store.actionPhraseOf(this.id());
    if (said !== '') {
      return said;
    }
    if ((rule ? this.store.knownRules() : this.store.knownActions()) !== null) {
      return 'Complete as partes marcadas para ver a frase.';
    }
    return this.store.validating()
      ? 'Conferindo…'
      : 'A frase aparece quando a conferência responder.';
  });
}
