import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { Action } from '@contract/api_responses';
import {
  MAX_STEPS,
  STEP_KINDS,
  newStep,
  scopeOf,
  stepCount,
  type Leaf,
  type Step,
  type StepKind,
} from '@shared/game/action-edit';
import { replaceAt } from '@shared/game/campaign-edit';
import { effectChoices, type Choices } from '@shared/game/rule-edit';
import { DvBlank } from '@shared/ui/blank/blank';
import { DvButton } from '@shared/ui/button/button';
import { DvChoice } from '@shared/ui/choice/choice';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvNotice } from '@shared/ui/notice/notice';
import { map } from 'rxjs';
import { ActionStep } from '../components/action-step';
import { NameIdFields } from '../components/name-id-fields';
import { EditorStore } from '../editor.store';
import { UNNAMED } from './rule-section';

type Branch = 'on_pass' | 'on_fail';

/**
 * Uma ação própria da campanha, montada como frase com lacunas: nome, quem pode usar, alvo e passos (o teste tem os
 * ramos "se passar" e "se falhar"), direto na campanha: cada mudança já vale e é conferida. Mostra a frase do servidor e
 * os erros de autoria que ele disse da ação.
 */
@Component({
  selector: 'dv-action-section',
  imports: [
    ActionStep,
    DvBlank,
    DvButton,
    DvChoice,
    DvField,
    DvIcon,
    DvInput,
    DvNotice,
    NameIdFields,
    RouterLink,
  ],
  templateUrl: './action-section.html',
  styleUrl: './rule-section.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ActionSection {
  protected readonly store = inject(EditorStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly unnamed = UNNAMED;
  protected readonly maxSteps = MAX_STEPS;

  /** A posição da ação na lista (o endereço `roteiro/acoes/2`). */
  protected readonly index = toSignal(
    this.route.paramMap.pipe(map((p) => Number(p.get('posicao') ?? -1))),
    { initialValue: -1 },
  );
  protected readonly action = computed(() => this.store.campaign()?.actions[this.index()] ?? null);
  protected readonly vocabulary = this.store.vocabulary;
  protected readonly scope = computed(() => {
    const action = this.action();
    return action === null ? null : scopeOf(action);
  });
  protected readonly used = computed(() => {
    const action = this.action();
    return action === null ? 0 : stepCount(action);
  });
  protected readonly full = computed(() => this.used() >= MAX_STEPS);

  protected readonly roles = [
    {
      value: 'action',
      label: 'Jogadores, gastando a ação do turno',
      detail: 'Como atacar ou testar',
    },
    { value: 'host', label: 'Só o anfitrião', detail: 'Fica no painel dele' },
  ];
  protected readonly aims = [
    { value: '', label: 'ninguém' },
    { value: 'npc', label: 'um NPC do local' },
    { value: 'character', label: 'um personagem' },
    { value: 'location', label: 'um local ligado' },
  ];
  protected readonly difficulties = computed(() =>
    (this.store.rules()?.difficulties ?? []).map((d) => ({ value: d.id, label: d.name })),
  );

  /** Os tipos de passo que dá para acrescentar (o teste só no alto, e o que não tem o que citar vem com o motivo). */
  protected stepKinds(
    inBranch: boolean,
  ): { value: string; label: string; disabled: boolean; hint?: string }[] {
    const choices = this.store.conditionChoices();
    const reasons = new Map(
      (choices === null ? [] : effectChoices(choices as Choices)).map((c) => [c.kind, c.reason]),
    );
    return STEP_KINDS.filter((s) => !(inBranch && s.kind === 'check')).map((s) => {
      const reason =
        s.kind === 'check' && (this.store.rules()?.skills.length ?? 0) === 0
          ? 'O sistema não tem habilidades'
          : (reasons.get(s.kind as never) ?? '');
      return {
        value: s.kind,
        label: s.label,
        disabled: reason !== '',
        hint: reason || undefined,
      };
    });
  }

  /** A frase da ação, ou o que a impede de aparecer. */
  protected readonly phrase = computed(() => {
    const action = this.action();
    if (action === null) {
      return '';
    }
    const said = this.store.actionPhraseOf(action.id);
    if (said !== '') {
      return said;
    }
    if (this.store.knownActions() === null) {
      return this.store.validating()
        ? 'Conferindo a ação…'
        : 'A frase aparece quando a conferência responder.';
    }
    return 'Complete as lacunas para ver a frase.';
  });

  /** O que o servidor disse desta ação como um todo (o que não é de um passo só). */
  protected readonly problems = computed(() =>
    this.store
      .errors()
      .filter((e) => e.path === `actions.${this.index()}`)
      .map((e) => e.detail || e.message),
  );

  /** O que o servidor disse do passo `k` (de 0) de nível alto, sem o começo da frase. */
  protected stepProblem(k: number): string {
    const path = `actions.${this.index()}.steps.${k}`;
    return this.store
      .errors()
      .filter((e) => e.path === path)
      .map((e) => e.detail || e.message)
      .join('; ');
  }

  private save(patch: Partial<Action>): void {
    const action = this.action();
    if (action !== null) {
      this.store.replaceIn('actions', this.index(), { ...action, ...patch });
    }
  }

  protected setName(action: Action, name: string): void {
    const index = this.index();
    this.store.rename('action', action.id, name, (c) => ({
      ...c,
      actions: replaceAt(c.actions, index, { ...action, name }),
    }));
  }

  protected setDescription(event: Event): void {
    this.save({ description: fieldValue(event) });
  }

  protected setRole(role: string): void {
    this.save({ role: role as Action['role'], llm: role === 'host' ? false : this.action()?.llm });
  }

  protected setLlm(on: boolean): void {
    this.save({ llm: on });
  }

  protected setParam(value: string): void {
    this.save({ param: value === '' ? null : (value as Action['param']) });
  }

  protected setStep(k: number, step: Step): void {
    const action = this.action();
    if (action !== null) {
      this.save({ steps: replaceAt(action.steps, k, step) as Action['steps'] });
    }
  }

  protected addStep(kind: string): void {
    const action = this.action();
    const choices = this.store.conditionChoices();
    if (action === null || choices === null || this.full()) {
      return;
    }
    const step = newStep(
      kind as StepKind,
      choices as Choices,
      this.difficulties().map((d) => d.value),
      action,
    );
    this.save({ steps: [...action.steps, step] as Action['steps'] });
  }

  /** Toda ação precisa de um passo: o último não sai (acrescenta-se outro antes, ou remove-se a ação). */
  protected removeStep(k: number): void {
    const action = this.action();
    if (action !== null && action.steps.length > 1) {
      this.save({ steps: action.steps.filter((_, i) => i !== k) as Action['steps'] });
    }
  }

  // --- os ramos do teste ---------------------------------------------------------------

  protected leaves(step: Step, branch: Branch): Leaf[] {
    return step.effect === 'check' ? (step[branch] as Leaf[]) : [];
  }

  private setLeaves(k: number, branch: Branch, leaves: Leaf[]): void {
    const step = this.action()?.steps[k];
    if (step?.effect === 'check') {
      this.setStep(k, { ...step, [branch]: leaves } as Step);
    }
  }

  protected setLeaf(k: number, branch: Branch, j: number, leaf: Step): void {
    const step = this.action()?.steps[k];
    if (step !== undefined) {
      this.setLeaves(k, branch, replaceAt(this.leaves(step, branch), j, leaf as Leaf));
    }
  }

  protected addLeaf(k: number, branch: Branch, kind: string): void {
    const action = this.action();
    const step = action?.steps[k];
    const choices = this.store.conditionChoices();
    if (action === null || step === undefined || choices === null || this.full()) {
      return;
    }
    const leaf = newStep(
      kind as StepKind,
      choices as Choices,
      this.difficulties().map((d) => d.value),
      action,
      true,
    ) as Leaf;
    this.setLeaves(k, branch, [...this.leaves(step, branch), leaf]);
  }

  protected removeLeaf(k: number, branch: Branch, j: number): void {
    const step = this.action()?.steps[k];
    if (step !== undefined) {
      this.setLeaves(
        k,
        branch,
        this.leaves(step, branch).filter((_, i) => i !== j),
      );
    }
  }

  protected async remove(action: Action): Promise<void> {
    this.store.remove('action', action.id, `Ação "${action.name || UNNAMED}" removida.`);
    await this.router.navigate(['..'], { relativeTo: this.route });
  }
}
