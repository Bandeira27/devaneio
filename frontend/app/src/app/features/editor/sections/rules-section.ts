import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { Rule } from '@contract/api_responses';
import { DvButton } from '@shared/ui/button/button';
import { DvState } from '@shared/ui/state/state';
import { DvIcon } from '@shared/ui/icon/icon';
import { EditorStore } from '../editor.store';
import { UNNAMED } from './rule-section';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';

/**
 * As regras da campanha, numa lista na ordem em que o jogo as aplica: número, nome e a frase que o servidor disse na
 * última conferência. Subir e descer mudam a ordem; "Editar" abre a regra; "Nova regra" cria uma e a abre. As do
 * sistema vêm antes e só aparecem numa frase. Regra com erro ou com ciclo sem confirmar avisa que precisa de atenção.
 */
@Component({
  selector: 'dv-rules-section',
  imports: [DvState, DvTooltip, DvButton, DvIcon, RouterLink],
  templateUrl: './rules-section.html',
  styleUrl: './rules-section.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RulesSection {
  protected readonly store = inject(EditorStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** As regras do sistema, numa frase (elas valem antes das da campanha e se mudam no sistema de regras). */
  protected readonly fromSystem = computed(() => {
    const rules = this.store.rules();
    const known = this.store.knownRules();
    if (rules === null || known === null) {
      return ''; // ainda não se sabe: melhor não dizer nada que dizer "não tem"
    }
    const name = rules.name;
    const count = known.filter((r) => r.origin === 'system').length;
    return count === 0
      ? `O sistema ${name} não tem regras: as daqui valem só nesta campanha.`
      : `O sistema ${name} tem ${count} regra${count === 1 ? '' : 's'}, aplicada${count === 1 ? '' : 's'} antes destas. Para mudá-las, edite o sistema de regras.`;
  });

  protected readonly unnamed = UNNAMED;

  /** A frase de uma regra, ou o que a impede de aparecer (lacuna faltando, ou a conferência ainda não respondeu). */
  protected phrase(rule: Rule): string {
    const said = this.store.phraseOf(rule.id);
    if (said !== '') {
      return said;
    }
    return this.store.knownRules() === null
      ? 'A frase aparece quando a conferência responder.'
      : 'Complete as lacunas para ver a frase.';
  }

  /** Muda a ordem e mantém o foco no mesmo botão, agora na posição nova (o nó muda de lugar na lista). */
  protected move(index: number, delta: -1 | 1, which: 'up' | 'down'): void {
    this.store.moveIn('rules', index, delta);
    afterNextRender(
      () => {
        const items = this.host.nativeElement.querySelectorAll('.rule');
        items[index + delta]?.querySelector<HTMLElement>(`[data-move="${which}"]`)?.focus();
      },
      { injector: this.injector },
    );
  }

  /** A regra tem erro do servidor, um campo errado ou um ciclo sem confirmar? */
  protected needsAttention(rule: Rule, index: number): boolean {
    return (
      this.store.problemsOf('regra', rule.id).errors.length > 0 ||
      this.store.errorAt(`rules.${index}`) !== '' ||
      this.store.cycleOf(rule.id)?.confirmed === false
    );
  }

  protected async create(): Promise<void> {
    this.store.add('rule');
    const last = (this.store.campaign()?.rules.length ?? 1) - 1;
    await this.router.navigate([last], { relativeTo: this.route });
  }
}
