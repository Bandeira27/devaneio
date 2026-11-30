import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DvNotice } from '@shared/ui/notice/notice';
import { EditorStore } from '../editor.store';

/**
 * O que o servidor disse de um marco, fato, NPC ou recurso, junto dele: erros de integridade (por exemplo, uma condição que cita um
 * local que não existe mais) e avisos de autoria. O resumo lá em cima continua mostrando todos; aqui o autor vê o que
 * é deste item sem sair do formulário.
 */
@Component({
  selector: 'dv-item-problems',
  imports: [DvNotice],
  templateUrl: './item-problems.html',
  styleUrl: './item-problems.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ItemProblems {
  readonly word = input.required<'marco' | 'fato' | 'npc' | 'recurso' | 'regra'>();
  readonly id = input.required<string>();
  /** Frases que a tela do item já explica em palavras (e por isso não se repetem aqui). */
  readonly skip = input<(text: string) => boolean>(() => false);
  private readonly store = inject(EditorStore);
  protected readonly problems = computed(() => {
    const found = this.store.problemsOf(this.word(), this.id());
    const skip = this.skip();
    return {
      errors: found.errors.filter((e) => !skip(e)),
      findings: found.findings.filter((f) => !skip(f.text)),
    };
  });
}
