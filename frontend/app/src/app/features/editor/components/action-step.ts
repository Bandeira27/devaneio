import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { Campaign } from '@contract/api_responses';
import type { Step } from '@shared/game/action-edit';
import type { ActionScope, Effect } from '@shared/game/rule-edit';
import { DvBlank, type BlankOption } from '@shared/ui/blank/blank';
import { CheckLine } from './check-line';
import { RuleEffect } from './rule-effect';
import type { RuleVocabulary } from './rule-vocabulary';

/**
 * A linha de um passo de uma ação própria, com lacunas: o efeito (as mesmas linhas das regras, com "quem usa" e "o alvo
 * escolhido"), o movimento do grupo ou o teste de habilidade (habilidade e dificuldade; os ramos "se passar" e "se
 * falhar" ficam na tela da ação). Avisa com `edited`.
 */
@Component({
  selector: 'dv-action-step',
  imports: [CheckLine, DvBlank, RuleEffect],
  templateUrl: './action-step.html',
  styleUrl: './rule-line.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ActionStep {
  readonly step = input.required<Step>();
  readonly scope = input.required<ActionScope>();
  readonly campaign = input.required<Campaign>();
  readonly vocabulary = input.required<RuleVocabulary>();
  readonly difficulties = input.required<readonly BlankOption[]>();
  /** O que o servidor disse do quanto deste passo, ou `''`. */
  readonly problem = input('');
  readonly edited = output<Step>();

  /** O passo, quando é um efeito comum (nem teste, nem movimento). */
  protected readonly effect = computed(() => {
    const step = this.step();
    return step.effect === 'move' || step.effect === 'check' ? null : (step as Effect);
  });

  /** O local do movimento: o escolhido por quem usa, ou um dos locais da campanha. */
  protected readonly places = computed<BlankOption[]>(() => [
    ...(this.scope().param === 'location'
      ? [{ value: '', label: 'o local escolhido' }]
      : [
          {
            value: '',
            label: 'o local escolhido',
            disabled: true,
            hint: 'A ação não pede um local',
          },
        ]),
    ...this.vocabulary().locations,
  ]);

  protected patch(patch: Record<string, unknown>): void {
    this.edited.emit({ ...this.step(), ...patch } as Step);
  }

  protected setPlace(value: string): void {
    this.patch({ to_location_id: value === '' ? null : value });
  }
}
