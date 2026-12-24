import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import type { Rule } from '@contract/api_responses';
import { DvButton } from '@shared/ui/button/button';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvNotice } from '@shared/ui/notice/notice';
import { EditorStore } from '../../editor.store';
import { UNNAMED } from '../rule-vocabulary';

/**
 * O ciclo de que uma regra faz parte: regras que se disparam em roda podem não parar, e o servidor só aceita gravar com
 * alguém dizendo por que param. Mostra quem está na roda, pede a confirmação com o motivo (`ackChange`), diz quando
 * outra regra já confirmou e oferece tirar a confirmação de um ciclo que não existe mais. Sem ciclo, não aparece.
 */
@Component({
  selector: 'dv-rule-cycle',
  imports: [DvButton, DvField, DvInput, DvNotice],
  templateUrl: './rule-cycle.html',
  styleUrl: './rule-cycle.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RuleCycle {
  readonly rule = input.required<Rule>();
  readonly ackChange = output<Rule['cycle_ack']>();

  private readonly store = inject(EditorStore);
  protected readonly fieldValue = fieldValue;
  /** Enquanto o autor ainda escreve o motivo (a confirmação só vai à regra com um motivo). */
  protected readonly confirming = signal(false);

  /** O ciclo da regra, com os nomes das regras dele e quem já o confirma. */
  protected readonly cycle = computed(() => {
    const rule = this.rule();
    const found = this.store.cycleOf(rule.id);
    if (found === null) {
      return null;
    }
    const names = new Map((this.store.knownRules() ?? []).map((r) => [r.id, r.name || UNNAMED]));
    const named = found.rules.map((id) =>
      id === rule.id ? 'esta regra' : `“${names.get(id) ?? UNNAMED}”`,
    );
    const same = (ids: readonly string[]): boolean =>
      ids.length === found.rules.length && ids.every((id) => found.rules.includes(id));
    const mine = rule.cycle_ack !== null && same(rule.cycle_ack.cycle);
    const owner = (this.store.campaign()?.rules ?? []).find(
      (r) => r.id !== rule.id && r.cycle_ack !== null && same(r.cycle_ack.cycle),
    );
    return {
      ...found,
      alone: found.rules.length === 1,
      names: named.join(', '),
      mine,
      /** A confirmação desta regra é de outro ciclo (as regras mudaram). */
      stale: rule.cycle_ack !== null && !mine,
      /** Outra regra já confirma este ciclo. */
      elsewhere: owner === undefined ? '' : owner.name || UNNAMED,
    };
  });

  /** A regra confirma um ciclo que não existe mais (e a conferência sabe dos ciclos). */
  protected readonly staleAck = computed(
    () =>
      this.rule().cycle_ack !== null && this.cycle() === null && this.store.knownCycles() !== null,
  );

  /** Marcar abre o motivo; a confirmação só vai à regra quando há um motivo (o servidor não aceita sem). */
  protected confirm(on: boolean): void {
    this.confirming.set(on);
    if (!on) {
      this.ackChange.emit(null);
    }
  }

  protected setReason(reason: string): void {
    const cycle = this.cycle();
    if (cycle !== null) {
      this.ackChange.emit(
        reason.trim() ? { cycle: [...cycle.rules] as [string, ...string[]], reason } : null,
      );
    }
  }

  protected drop(): void {
    this.confirming.set(false);
    this.ackChange.emit(null);
  }
}
