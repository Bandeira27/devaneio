import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { Rule } from '@contract/api_responses';
import { replaceAt } from '@shared/game/campaign-edit';
import {
  asLine,
  conditionChoices,
  effectChoices,
  fromLine,
  hasActor,
  newCondition,
  newEffect,
  type Choices,
  type ConditionKind,
  type ConditionLine,
  type Effect,
  type EffectKind,
  type Trigger,
} from '@shared/game/rule-edit';
import { DvBlank } from '@shared/ui/blank/blank';
import { DvButton } from '@shared/ui/button/button';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvNotice } from '@shared/ui/notice/notice';
import { map } from 'rxjs';
import { ItemProblems } from '../components/item-problems';
import { NameIdFields } from '../components/name-id-fields';
import { RuleCondition } from '../components/rule-condition';
import { RuleEffect } from '../components/rule-effect';
import { RuleTrigger } from '../components/rule-trigger';
import { vocabulary } from '../components/rule-vocabulary';
import { EditorStore } from '../editor.store';

/** As frases do servidor que a tela já mostra no lugar dela: o quanto de um efeito e a confirmação de ciclo. */
const SHOWN_IN_PLACE = /, efeito \d+:|cycle_ack confirma/;
/** O "essa pessoa" que sobrou: só se mostra no lugar quando todas as condições estão em linhas. */
const ACTOR_LEFT = /não tem quem o evento afeta/;

/** Uma regra sem nome, como as telas a chamam (o id não é para o autor). */
export const UNNAMED = '(sem nome)';

/**
 * Uma regra da campanha, montada como frase com lacunas: nome, para que serve, "quando", "se" (todas precisam valer) e
 * "então", direto na campanha (cada mudança já vale e é conferida; erro só impede gravar). Mostra a frase do servidor,
 * o que ele disse da regra e, se ela está num ciclo, a confirmação de que o ciclo termina, com o motivo.
 *
 * Foco: depois de acrescentar uma linha ele vai à primeira lacuna dela; depois de tirar, ao × da linha que ocupou o
 * lugar (ou ao botão de acrescentar, se era a última).
 */
@Component({
  selector: 'dv-rule-section',
  imports: [
    DvBlank,
    DvButton,
    DvField,
    DvIcon,
    DvInput,
    DvNotice,
    ItemProblems,
    NameIdFields,
    RouterLink,
    RuleCondition,
    RuleEffect,
    RuleTrigger,
  ],
  templateUrl: './rule-section.html',
  styleUrl: './rule-section.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RuleSection {
  protected readonly store = inject(EditorStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  protected readonly fieldValue = fieldValue;
  protected readonly unnamed = UNNAMED;

  /** A posição da regra na lista (o endereço `roteiro/regras/2`). */
  protected readonly index = toSignal(
    this.route.paramMap.pipe(map((p) => Number(p.get('posicao') ?? -1))),
    { initialValue: -1 },
  );
  protected readonly rule = computed(() => this.store.campaign()?.rules[this.index()] ?? null);
  protected readonly actor = computed(() => {
    const rule = this.rule();
    return rule !== null && hasActor(rule.on, this.store.eventsWithActor());
  });
  protected readonly vocabulary = computed(() => {
    const campaign = this.store.campaign();
    return campaign === null ? null : vocabulary(campaign, this.store.rules());
  });
  protected readonly lines = computed(() => (this.rule()?.when ?? []).map(asLine));
  private readonly choices = computed<Choices | null>(() => {
    const campaign = this.store.campaign();
    return campaign === null ? null : { campaign, ...this.store.ruleChoices() };
  });
  protected readonly conditionKinds = computed(() =>
    (this.choices() === null ? [] : conditionChoices(this.choices() as Choices)).map((c) => ({
      value: c.kind,
      label: c.label,
      disabled: c.reason !== '',
      hint: c.reason || undefined,
    })),
  );
  protected readonly effectKinds = computed(() =>
    (this.choices() === null ? [] : effectChoices(this.choices() as Choices)).map((e) => ({
      value: e.kind,
      label: e.label,
      disabled: e.reason !== '',
      hint: e.reason || undefined,
    })),
  );

  /** As frases do servidor que já aparecem no lugar delas, e não se repetem em cima. */
  protected readonly shownInPlace = (text: string): boolean =>
    SHOWN_IN_PLACE.test(text) || (ACTOR_LEFT.test(text) && this.lines().every((l) => l !== null));

  /** A frase da regra, ou o que a impede de aparecer (lacuna faltando, conferência a caminho ou que falhou). */
  protected readonly phrase = computed(() => {
    const rule = this.rule();
    if (rule === null) {
      return '';
    }
    const said = this.store.phraseOf(rule.id);
    if (said !== '') {
      return said;
    }
    if (this.store.knownRules() === null) {
      return this.store.validating()
        ? 'Conferindo a regra…'
        : 'A frase aparece quando a conferência responder.';
    }
    return 'Complete as lacunas para ver a frase.';
  });

  // --- ciclo ---------------------------------------------------------------------------

  /** Enquanto o autor ainda escreve o motivo (a confirmação só vai à regra com um motivo). */
  protected readonly confirming = signal(false);

  /** O ciclo da regra, com os nomes das regras dele e quem já o confirma. */
  protected readonly cycle = computed(() => {
    const rule = this.rule();
    const found = rule === null ? null : this.store.cycleOf(rule.id);
    if (rule === null || found === null) {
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
  protected readonly staleAck = computed(() => {
    const rule = this.rule();
    return (
      (rule?.cycle_ack ?? null) !== null &&
      this.cycle() === null &&
      this.store.knownCycles() !== null
    );
  });

  /** O que o servidor disse do quanto de um efeito ("…, efeito 2: fórmula usa 'XYZ'…"), sem o começo. */
  protected effectProblem(position: number): string {
    const rule = this.rule();
    if (rule === null) {
      return '';
    }
    const tag = `, efeito ${position + 1}:`;
    const found = this.store.problemsOf('regra', rule.id).errors.find((e) => e.includes(tag));
    return found === undefined ? '' : found.slice(found.indexOf(tag) + tag.length).trim();
  }

  private save(patch: Partial<Rule>): void {
    const rule = this.rule();
    if (rule !== null) {
      this.store.replaceIn('rules', this.index(), { ...rule, ...patch });
    }
  }

  protected setName(rule: Rule, name: string): void {
    const index = this.index();
    this.store.rename('rule', rule.id, name, (c) => ({
      ...c,
      rules: replaceAt(c.rules, index, { ...rule, name }),
    }));
  }

  protected setDescription(event: Event): void {
    this.save({ description: fieldValue(event) });
  }

  protected setTrigger(on: Trigger): void {
    this.save({ on });
  }

  protected setCondition(position: number, line: ConditionLine): void {
    const rule = this.rule();
    if (rule !== null) {
      this.save({ when: replaceAt(rule.when, position, fromLine(line)) });
    }
  }

  protected addCondition(kind: string): void {
    const rule = this.rule();
    const choices = this.choices();
    if (rule === null || choices === null) {
      return;
    }
    const line = newCondition(kind as ConditionKind, choices, this.actor());
    this.save({ when: [...rule.when, fromLine(line)] });
    this.focusLater('conditions', rule.when.length, 'button.blank, input');
  }

  protected removeCondition(position: number): void {
    const rule = this.rule();
    if (rule !== null) {
      this.save({ when: rule.when.filter((_, i) => i !== position) });
      this.focusLater('conditions', position, '.row__remove');
    }
  }

  protected setEffect(position: number, effect: Effect): void {
    const rule = this.rule();
    if (rule !== null) {
      this.save({ do: replaceAt(rule.do, position, effect) as Rule['do'] });
    }
  }

  protected addEffect(kind: string): void {
    const rule = this.rule();
    const choices = this.choices();
    if (rule === null || choices === null) {
      return;
    }
    const effect = newEffect(kind as EffectKind, choices, this.actor());
    this.save({ do: [...rule.do, effect] as Rule['do'] });
    this.focusLater('effects', rule.do.length, 'button.blank, input');
  }

  /** Toda regra precisa de um efeito: o último não sai (acrescenta-se outro antes, ou remove-se a regra). */
  protected removeEffect(position: number): void {
    const rule = this.rule();
    if (rule !== null && rule.do.length > 1) {
      this.save({ do: rule.do.filter((_, i) => i !== position) as Rule['do'] });
      this.focusLater('effects', position, '.row__remove');
    }
  }

  /**
   * Depois de desenhar, leva o foco a `selector` na linha `row` de uma parte; sem essa linha (a última saiu), ao botão
   * de acrescentar da parte. O nó que tinha o foco pode ter sido destruído: sem isso o foco cairia no topo da página.
   */
  private focusLater(part: 'conditions' | 'effects', row: number, selector: string): void {
    afterNextRender(
      () => {
        const root = this.host.nativeElement.querySelector(`[data-part="${part}"]`);
        const line = root?.querySelectorAll('.row')[row];
        const target =
          line?.querySelector<HTMLElement>(selector) ??
          root?.querySelector<HTMLElement>('.add button');
        target?.focus();
      },
      { injector: this.injector },
    );
  }

  /** Marcar abre o motivo; a confirmação só vai à regra quando há um motivo (o servidor não aceita sem). */
  protected confirmCycle(on: boolean): void {
    this.confirming.set(on);
    if (!on) {
      this.save({ cycle_ack: null });
    }
  }

  protected setReason(event: Event): void {
    const cycle = this.cycle();
    const reason = fieldValue(event);
    if (cycle === null) {
      return;
    }
    this.save({
      cycle_ack: reason.trim()
        ? { cycle: [...cycle.rules] as [string, ...string[]], reason }
        : null,
    });
  }

  protected dropStaleAck(): void {
    this.confirming.set(false);
    this.save({ cycle_ack: null });
  }

  protected async remove(rule: Rule): Promise<void> {
    this.store.remove(
      'rule',
      rule.id,
      `Regra "${rule.name || UNNAMED}" removida. As confirmações de ciclo que a citavam ficam com erro até você mudá-las.`,
    );
    await this.router.navigate(['..'], { relativeTo: this.route });
  }
}
