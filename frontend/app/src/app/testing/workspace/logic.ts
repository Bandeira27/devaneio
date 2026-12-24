import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import type { Action, Rule } from '@contract/api_responses';
import {
  newStep,
  scopeOf,
  STEP_KINDS,
  type Leaf,
  type Step,
  type StepKind,
} from '@shared/game/action-edit';
import {
  GROUP_MODES,
  groupOf,
  MAX_SCREEN_DEPTH,
  nodeOf,
  withChildren,
  withMode,
  type GroupMode,
} from '@shared/game/condition-tree';
import type { RuleCondition } from '@shared/game/references';
import {
  conditionChoices,
  effectChoices,
  fromLine,
  hasActor,
  newCondition,
  newEffect,
  newTrigger,
  TRIGGERS,
  type ConditionKind,
  type ConditionLine,
  type Effect,
  type EffectKind,
  type TriggerKind,
} from '@shared/game/rule-edit';
import { DvBlank } from '@shared/ui/blank/blank';
import { DvButton } from '@shared/ui/button/button';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvPiece, DvPieceBoard, DvPieceSlot, DvPieceTray } from '@shared/ui/piece/piece';
import { ActionStep } from '../../features/editor/components/action-step';
import { ConditionTree } from '../../features/editor/components/condition-tree';
import { RuleCondition as ConditionLineView } from '../../features/editor/components/rule-condition';
import { RuleEffect } from '../../features/editor/components/rule-effect';
import { RuleTrigger } from '../../features/editor/components/rule-trigger';
import { SYSTEM } from './campaign';
import { Desk } from './desk';

/** As formas das peças: a cor vem sempre com o contorno próprio e o rótulo do lugar em que a peça mora. */
const PIECES = `
  .piece {
    position: relative;
    display: flex;
    align-items: start;
    justify-content: space-between;
    gap: var(--dv-space-2);
    padding: var(--dv-space-2) var(--dv-space-3);
  }
`;

/** O × que tira uma peça. */
@Component({
  selector: 'dv-demo-remove',
  imports: [DvButton, DvIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      dvButton
      dvSize="sm"
      type="button"
      [disabled]="blocked()"
      [attr.aria-label]="label()"
      (click)="removed.emit()"
    >
      <dv-icon name="close" size="sm" />
    </button>
  `,
})
class DemoRemove {
  readonly label = input.required<string>();
  readonly blocked = input(false);
  readonly removed = output();
}

/** O encaixe das condições: losangos (pontas dos lados), e um grupo é uma boca com outro encaixe dentro. */
@Component({
  selector: 'dv-demo-conditions',
  imports: [ConditionLineView, DemoRemove, DvBlank, DvPieceSlot],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="slot" dvPieceSlot="condition:" #slot="dvPieceSlot" (placed)="add($event)">
      @for (condition of conditions(); track $index; let i = $index) {
        @let node = nodeOf(condition);
        @if (node.type === 'group') {
          <div class="group" role="group" [attr.aria-label]="'Grupo ' + (i + 1)">
            <div class="group__head">
              <span>
                <dv-blank
                  label="Como se juntam"
                  [options]="modes"
                  [value]="node.mode"
                  (valueChange)="setMode(i, $event)"
                />
              </span>
              <dv-demo-remove
                [label]="'Tirar o grupo ' + (i + 1)"
                [blocked]="last()"
                (removed)="remove(i)"
              />
            </div>
            <dv-demo-conditions
              [conditions]="node.of"
              [actor]="actor()"
              [depth]="depth() + 1"
              [required]="true"
              (changed)="setChildren(i, $event)"
            />
          </div>
        } @else if (node.type === 'line') {
          <div class="piece condition">
            <dv-rule-condition
              [line]="node.line"
              [actor]="actor()"
              [vocabulary]="desk.words()"
              (edited)="setLine(i, $event)"
            />
            <dv-demo-remove
              [label]="'Tirar a condição ' + (i + 1)"
              [blocked]="last()"
              (removed)="remove(i)"
            />
          </div>
        }
      } @empty {
        <p class="dv-note">Sempre, sem condição.</p>
      }
      @if (slot.state() === 'refuses') {
        <p class="refuse">Aqui só cabem condições.</p>
      } @else {
        <span class="adds">
          <dv-blank
            label="Encaixar condição"
            placeholder="condição"
            [action]="true"
            [options]="kinds()"
            (picked)="add('condition:' + $event)"
          />
          @if (depth() <= maxDepth) {
            <dv-blank
              label="Encaixar grupo"
              placeholder="grupo"
              [action]="true"
              [options]="groups"
              (picked)="add('condition:group:' + $event)"
            />
          }
        </span>
      }
    </div>
  `,
  styles: [
    PIECES,
    `
      :host {
        display: block;
      }
      .slot,
      .group {
        display: grid;
        gap: var(--dv-space-2);
      }
      .slot {
        justify-items: start;
        padding: var(--dv-space-2);
        border: var(--dv-border-width-strong) solid transparent;
        background: var(--dv-surface-0);
      }
      .slot[data-slot='accepts'] {
        border-color: var(--dv-ok);
      }
      .slot[data-slot='refuses'] {
        border-color: var(--dv-line);
        border-style: dashed;
      }
      .refuse {
        margin: 0;
        color: var(--dv-warn);
      }
      .condition {
        isolation: isolate;
        padding-inline: var(--dv-space-6);
      }
      .condition::before {
        content: '';
        position: absolute;
        inset: 0;
        z-index: -1;
        background: var(--dv-surface-3);
        clip-path: polygon(
          0 50%,
          var(--dv-space-4) 0,
          calc(100% - var(--dv-space-4)) 0,
          100% 50%,
          calc(100% - var(--dv-space-4)) 100%,
          var(--dv-space-4) 100%
        );
      }
      .group {
        width: 100%;
        padding: var(--dv-space-2);
        border-inline-start: var(--dv-space-3) solid var(--dv-dusk);
        background: var(--dv-surface-3);
      }
      .group__head {
        display: flex;
        justify-content: space-between;
        gap: var(--dv-space-2);
      }
      .adds {
        display: flex;
        flex-wrap: wrap;
        gap: var(--dv-space-2);
      }
    `,
  ],
})
class DemoConditions {
  readonly conditions = input.required<readonly RuleCondition[]>();
  readonly actor = input(false);
  readonly depth = input(1);
  readonly required = input(false);
  readonly changed = output<RuleCondition[]>();

  protected readonly desk = inject(Desk);
  protected readonly nodeOf = nodeOf;
  protected readonly maxDepth = MAX_SCREEN_DEPTH;
  protected readonly modes = GROUP_MODES.map((m) => ({
    value: m.mode,
    label: m.label,
    hint: m.hint,
  }));
  protected readonly groups = this.modes.map((m) => ({ ...m, label: `Um grupo de “${m.label}”` }));
  protected readonly kinds = computed(() =>
    conditionChoices(this.desk.choices()).map((c) => ({
      value: c.kind,
      label: c.label,
      disabled: c.reason !== '',
      hint: c.reason || undefined,
    })),
  );
  protected readonly last = computed(() => this.required() && this.conditions().length === 1);

  private swap(index: number, next: RuleCondition): void {
    this.changed.emit(this.conditions().map((c, i) => (i === index ? next : c)));
  }
  protected setLine(index: number, line: ConditionLine): void {
    this.swap(index, fromLine(line));
  }
  protected setMode(index: number, mode: string): void {
    this.swap(index, withMode(this.conditions()[index] as RuleCondition, mode as GroupMode));
  }
  protected setChildren(index: number, of: readonly RuleCondition[]): void {
    this.swap(index, withChildren(this.conditions()[index] as RuleCondition, of));
  }
  protected remove(index: number): void {
    this.changed.emit(this.conditions().filter((_, i) => i !== index));
  }
  protected add(piece: string): void {
    const [, kind = '', mode = ''] = piece.split(':');
    const fresh = (one: ConditionKind): RuleCondition =>
      fromLine(newCondition(one, this.desk.choices(), this.actor()));
    this.changed.emit([
      ...this.conditions(),
      kind === 'group'
        ? groupOf(mode as GroupMode, [fresh('turn_at_least')])
        : fresh(kind as ConditionKind),
    ]);
  }
}

/** Uma regra em blocos: o chapéu do "quando", a boca do "se" e a pilha do "então". */
@Component({
  selector: 'dv-demo-rule-blocks',
  imports: [DemoConditions, DemoRemove, DvBlank, DvPieceSlot, RuleEffect, RuleTrigger],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let one = rule();
    <div class="stack">
      <section class="hat" dvPieceSlot="event:" #on="dvPieceSlot" (placed)="setKind($event)">
        <h3 class="key">Quando</h3>
        <dv-rule-trigger
          [trigger]="one.on"
          [vocabulary]="desk.words()"
          (edited)="save({ on: $event })"
        />
        @if (on.state() === 'refuses') {
          <p class="refuse">Aqui só cabe um evento.</p>
        } @else if (on.state() === 'accepts') {
          <p class="dv-note">Solte para trocar o evento.</p>
        }
      </section>
      <section class="mouth mouth--if">
        <h3 class="key">Se</h3>
        <dv-demo-conditions
          [conditions]="one.when"
          [actor]="actor()"
          (changed)="save({ when: $event })"
        />
      </section>
      <section class="mouth mouth--then">
        <h3 class="key">Então</h3>
        <div class="slot" dvPieceSlot="effect:" #then="dvPieceSlot" (placed)="add($event)">
          @for (effect of one.do; track $index; let i = $index) {
            <div class="piece effect">
              <dv-rule-effect
                [effect]="effect"
                [actor]="actor()"
                [campaign]="desk.campaign()"
                [vocabulary]="desk.words()"
                (edited)="setEffect(i, $event)"
              />
              <dv-demo-remove
                [label]="'Tirar o efeito ' + (i + 1)"
                [blocked]="one.do.length === 1"
                (removed)="remove(i)"
              />
            </div>
          }
          @if (then.state() === 'refuses') {
            <p class="refuse">Aqui só cabem efeitos.</p>
          } @else {
            <dv-blank
              label="Encaixar efeito"
              placeholder="efeito"
              [action]="true"
              [options]="kinds()"
              (picked)="add('effect:' + $event)"
            />
          }
        </div>
      </section>
    </div>
  `,
  styles: [
    PIECES,
    `
      .stack {
        display: grid;
        max-width: 48rem;
      }
      .key {
        margin: 0 0 var(--dv-space-1);
        font-size: var(--dv-text-note);
        font-weight: var(--dv-weight-regular);
        letter-spacing: var(--dv-tracking-label);
        text-transform: uppercase;
      }
      .hat,
      .mouth {
        background: var(--dv-surface-2);
        border: var(--dv-border-width-strong) solid var(--dv-line);
        border-inline-start: var(--dv-space-3) solid var(--dv-amber);
        padding: var(--dv-space-3);
      }
      .hat {
        position: relative;
        margin-top: var(--dv-space-3);
      }
      /* O chapéu: um degrau em cima, que diz "a regra começa aqui". */
      .hat::before {
        content: '';
        position: absolute;
        bottom: 100%;
        inset-inline-start: calc(-1 * var(--dv-space-3));
        width: 8rem;
        height: var(--dv-space-3);
        background: var(--dv-amber);
      }
      .hat[data-slot='accepts'],
      .slot[data-slot='accepts'] {
        border-color: var(--dv-ok);
      }
      .mouth {
        border-top: 0;
      }
      .mouth--if {
        border-inline-start-color: var(--dv-dusk);
      }
      .mouth--then {
        border-inline-start-color: var(--dv-clay);
      }
      .slot {
        display: grid;
        justify-items: start;
        gap: var(--dv-space-3);
        padding: var(--dv-space-2);
        border: var(--dv-border-width-strong) solid transparent;
        background: var(--dv-surface-0);
      }
      .slot[data-slot='refuses'] {
        border: var(--dv-border-width-strong) dashed var(--dv-line);
      }
      .refuse {
        margin: var(--dv-space-1) 0 0;
        color: var(--dv-warn);
      }
      .effect {
        background: var(--dv-surface-3);
      }
      /* O dente que encaixa um efeito no de baixo. */
      .effect::after {
        content: '';
        position: absolute;
        top: 100%;
        inset-inline-start: var(--dv-space-6);
        width: var(--dv-space-6);
        height: var(--dv-space-2);
        background: var(--dv-surface-3);
      }
    `,
  ],
})
class DemoRuleBlocks {
  readonly rule = input.required<Rule>();
  protected readonly desk = inject(Desk);
  protected readonly actor = computed(() => hasActor(this.rule().on, SYSTEM.events_with_actor));
  protected readonly kinds = computed(() =>
    effectChoices(this.desk.choices()).map((e) => ({
      value: e.kind,
      label: e.label,
      disabled: e.reason !== '',
      hint: e.reason || undefined,
    })),
  );

  protected save(patch: Partial<Rule>): void {
    this.desk.setRule({ ...this.rule(), ...patch });
  }
  protected setKind(piece: string): void {
    this.save({ on: newTrigger(piece.split(':')[1] as TriggerKind) });
  }
  private effects(next: Effect[]): void {
    this.save({ do: next as Rule['do'] });
  }
  protected setEffect(index: number, effect: Effect): void {
    this.effects(this.rule().do.map((e, i) => (i === index ? effect : e)));
  }
  protected add(piece: string): void {
    const kind = piece.split(':')[1] as EffectKind;
    this.effects([
      ...this.rule().do,
      newEffect(kind, this.desk.choices(), this.actor(), this.rule().on),
    ]);
  }
  protected remove(index: number): void {
    this.effects(this.rule().do.filter((_, i) => i !== index));
  }
}

/** A mesma regra em frase com lacunas, como o editor de hoje a monta. */
@Component({
  selector: 'dv-demo-rule-phrase',
  imports: [ConditionTree, DemoRemove, DvBlank, RuleEffect, RuleTrigger],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let one = rule();
    <div class="sentence dv-lede">
      <section class="part">
        <h3 class="dv-note">Quando</h3>
        <dv-rule-trigger
          [trigger]="one.on"
          [vocabulary]="desk.words()"
          (edited)="save({ on: $event })"
        />
      </section>
      <section class="part">
        <h3 class="dv-note">Se</h3>
        <dv-condition-tree
          empty="Sempre (nenhuma condição)."
          [conditions]="one.when"
          [vocabulary]="desk.words()"
          [choices]="desk.choices()"
          [actor]="actor()"
          (conditionsChange)="save({ when: $any($event) })"
        />
      </section>
      <section class="part">
        <h3 class="dv-note">Então</h3>
        <div class="lines">
          @for (effect of one.do; track $index; let i = $index) {
            <div class="row">
              <dv-rule-effect
                [effect]="effect"
                [actor]="actor()"
                [campaign]="desk.campaign()"
                [vocabulary]="desk.words()"
                (edited)="setEffect(i, $event)"
              />
              <dv-demo-remove
                [label]="'Tirar o efeito ' + (i + 1)"
                [blocked]="one.do.length === 1"
                (removed)="remove(i)"
              />
            </div>
          }
          <dv-blank
            label="Acrescentar efeito"
            placeholder="efeito"
            [action]="true"
            [options]="kinds()"
            (picked)="add('effect:' + $event)"
          />
        </div>
      </section>
    </div>
  `,
  styles: `
    .sentence,
    .lines {
      display: grid;
      gap: var(--dv-space-3);
    }
    .lines {
      justify-items: start;
    }
    .part {
      display: grid;
      gap: var(--dv-space-2);
      padding-top: var(--dv-space-3);
      border-top: var(--dv-border-width) solid var(--dv-line);
    }
    .row {
      display: grid;
      grid-template-columns: minmax(0, max-content) auto;
      align-items: start;
      gap: var(--dv-space-2);
    }
  `,
})
class DemoRulePhrase extends DemoRuleBlocks {}

/** Uma ação em blocos: o teste é uma peça com duas bocas, "se passar" e "se falhar". */
@Component({
  selector: 'dv-demo-action-blocks',
  imports: [ActionStep, DemoRemove, DvBlank],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let one = action();
    <div class="stack">
      <section class="hat">
        <h3 class="key">Quando alguém usar</h3>
        <p>{{ one.name }}, escolhendo um personagem</p>
      </section>
      <section class="steps">
        @for (step of one.steps; track $index; let i = $index) {
          <div class="step" [class.step--test]="step.effect === 'check'">
            <div class="step__head">
              <dv-action-step
                [step]="step"
                [scope]="scope()"
                [campaign]="desk.campaign()"
                [vocabulary]="desk.words()"
                [difficulties]="difficulties"
                (edited)="setStep(i, $event)"
              />
              <dv-demo-remove
                [label]="'Tirar o passo ' + (i + 1)"
                [blocked]="one.steps.length === 1"
                (removed)="save(without(i))"
              />
            </div>
            @if (step.effect === 'check') {
              @for (branch of branches; track branch.key) {
                <div class="mouth" role="group" [attr.aria-label]="branch.title">
                  <h4 class="key">{{ branch.title }}</h4>
                  @for (leaf of leaves(step, branch.key); track $index; let j = $index) {
                    <div class="step step__head">
                      <dv-action-step
                        [step]="leaf"
                        [scope]="scope()"
                        [campaign]="desk.campaign()"
                        [vocabulary]="desk.words()"
                        [difficulties]="difficulties"
                        (edited)="setLeaf(i, branch.key, j, $event)"
                      />
                      <dv-demo-remove
                        [label]="'Tirar o passo ' + (j + 1) + ' de “' + branch.title + '”'"
                        (removed)="setLeaf(i, branch.key, j, null)"
                      />
                    </div>
                  }
                  <dv-blank
                    [label]="'Encaixar passo: ' + branch.title"
                    placeholder="passo"
                    [action]="true"
                    [options]="leafKinds"
                    (picked)="setLeaf(i, branch.key, 99, fresh($event))"
                  />
                </div>
              }
            }
          </div>
        }
        <dv-blank
          label="Encaixar passo"
          placeholder="passo"
          [action]="true"
          [options]="stepKinds"
          (picked)="append(fresh($event))"
        />
      </section>
    </div>
  `,
  styles: `
    .stack,
    .steps,
    .mouth {
      display: grid;
      max-width: 48rem;
    }
    .steps,
    .mouth {
      justify-items: start;
      gap: var(--dv-space-3);
    }
    .hat,
    .steps {
      padding: var(--dv-space-3);
      border-inline-start: var(--dv-space-3) solid var(--dv-clay);
      background: var(--dv-surface-2);
    }
    .hat {
      border-color: var(--dv-amber);
    }
    .hat p {
      margin: 0;
    }
    .key {
      margin: 0;
      font-size: var(--dv-text-note);
      font-weight: var(--dv-weight-regular);
      letter-spacing: var(--dv-tracking-label);
      text-transform: uppercase;
    }
    .step {
      padding: var(--dv-space-2) var(--dv-space-3);
      background: var(--dv-surface-3);
    }
    .step--test {
      display: grid;
      gap: var(--dv-space-2);
      width: 100%;
    }
    .step__head {
      display: flex;
      align-items: start;
      justify-content: space-between;
      gap: var(--dv-space-2);
    }
    .mouth {
      padding: var(--dv-space-2);
      border-inline-start: var(--dv-border-width-strong) solid var(--dv-bronze);
      background: var(--dv-surface-0);
    }
  `,
})
class DemoActionBlocks {
  readonly action = input.required<Action>();
  protected readonly desk = inject(Desk);
  protected readonly scope = computed(() => scopeOf(this.action()));
  protected readonly branches = [
    { key: 'on_pass', title: 'Se passar' },
    { key: 'on_fail', title: 'Se falhar' },
  ] as const;
  protected readonly difficulties = SYSTEM.difficulties.map((d) => ({
    value: d.id,
    label: d.name,
  }));
  protected readonly stepKinds = STEP_KINDS.map((s) => ({ value: s.kind, label: s.label }));
  protected readonly leafKinds = this.stepKinds.filter((s) => s.value !== 'check');

  protected leaves(step: Step, branch: 'on_pass' | 'on_fail'): Leaf[] {
    return step.effect === 'check' ? (step[branch] as Leaf[]) : [];
  }
  protected fresh(kind: string): Step {
    return newStep(
      kind as StepKind,
      this.desk.choices(),
      SYSTEM.difficulties.map((d) => d.id),
      this.action(),
    );
  }
  protected append(step: Step): void {
    this.save([...this.action().steps, step]);
  }
  protected without(index: number): Step[] {
    return this.action().steps.filter((_, i) => i !== index);
  }
  protected save(steps: Step[]): void {
    this.desk.setAction({ ...this.action(), steps: steps as Action['steps'] });
  }
  protected setStep(index: number, step: Step): void {
    this.save(this.action().steps.map((s, i) => (i === index ? step : s)));
  }
  /** Troca um passo de um ramo; `null` o tira, e uma posição além do fim o acrescenta. */
  protected setLeaf(
    index: number,
    branch: 'on_pass' | 'on_fail',
    at: number,
    leaf: Step | null,
  ): void {
    const step = this.action().steps[index];
    if (step?.effect === 'check') {
      const next: Step[] = [...step[branch]];
      next.splice(at, 1, ...(leaf === null ? [] : [leaf]));
      this.setStep(index, { ...step, [branch]: next } as Step);
    }
  }
}

/** A bandeja de peças: arrasta-se até o encaixe, ou toca-se nela para encaixar no fim do lugar certo. */
@Component({
  selector: 'dv-demo-palette',
  imports: [DvDisclosure, DvPiece, DvPieceTray],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 class="dv-section">Peças</h2>
    <p class="dv-note">Arraste até o encaixe, ou toque para pôr no fim dele.</p>
    @for (group of groups(); track group.title) {
      <dv-disclosure [label]="group.title" [open]="group.kind !== 'event'">
        <div class="tray" dvPieceTray>
          @for (piece of group.pieces; track piece.id) {
            <button
              type="button"
              class="piece"
              [class]="'piece--' + group.kind"
              [dvPiece]="piece.id"
              [dvPieceFixed]="piece.reason !== ''"
              [disabled]="piece.reason !== ''"
              (click)="put(piece.id)"
            >
              {{ piece.label }}
              @if (piece.reason) {
                <small>{{ piece.reason }}</small>
              }
            </button>
          }
        </div>
      </dv-disclosure>
    }
  `,
  styles: `
    :host,
    .tray {
      display: grid;
      align-content: start;
      gap: var(--dv-space-2);
    }
    .piece {
      min-height: var(--dv-control-height);
      padding: var(--dv-space-1) var(--dv-space-3);
      border: 0;
      border-inline-start: var(--dv-space-2) solid var(--dv-clay);
      background: var(--dv-surface-3);
      color: var(--dv-text);
      font: inherit;
      font-size: var(--dv-text-note);
      text-align: start;
      cursor: grab;
    }
    .piece--event {
      border-color: var(--dv-amber);
    }
    .piece--condition {
      border-color: var(--dv-dusk);
    }
    .piece:disabled {
      color: var(--dv-text-disabled);
      cursor: not-allowed;
    }
    .piece small {
      display: block;
    }
  `,
})
class DemoPalette {
  readonly rule = input.required<Rule>();
  private readonly desk = inject(Desk);
  protected readonly groups = computed(() => [
    {
      kind: 'effect',
      title: 'Efeitos (então)',
      pieces: effectChoices(this.desk.choices()).map((e) => ({
        id: `effect:${e.kind}`,
        label: e.label,
        reason: e.reason,
      })),
    },
    {
      kind: 'condition',
      title: 'Condições (se)',
      pieces: [
        ...conditionChoices(this.desk.choices()).map((c) => ({
          id: `condition:${c.kind}`,
          label: c.label,
          reason: c.reason,
        })),
        { id: 'condition:group:any', label: 'Grupo: ao menos uma destas', reason: '' },
      ],
    },
    {
      kind: 'event',
      title: 'Eventos (quando)',
      pieces: TRIGGERS.map((t) => ({ id: `event:${t.kind}`, label: t.label, reason: '' })),
    },
  ]);

  /** O toque numa peça: faz o mesmo que soltá-la no encaixe de fora do tipo dela. */
  protected put(id: string): void {
    const [type, kind = ''] = id.split(':');
    const rule = this.rule();
    const choices = this.desk.choices();
    const actor = hasActor(rule.on, SYSTEM.events_with_actor);
    if (type === 'event') {
      this.desk.setRule({ ...rule, on: newTrigger(kind as TriggerKind) });
    } else if (type === 'effect') {
      const effect = newEffect(kind as EffectKind, choices, actor, rule.on);
      this.desk.setRule({ ...rule, do: [...rule.do, effect] as Rule['do'] });
    } else {
      const one = kind === 'group' ? 'turn_at_least' : (kind as ConditionKind);
      const line = fromLine(newCondition(one, choices, actor));
      const next = kind === 'group' ? groupOf('any', [line]) : line;
      this.desk.setRule({ ...rule, when: [...rule.when, next] });
    }
  }
}

/** Liga a story ao tipo de peça que está "no ar", para mostrar parado o que o arrastar mostra em movimento. */
@Component({
  selector: 'dv-demo-lifted',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '',
  styles: ':host { display: none; }', // só liga o estado: não pode ocupar uma coluna da grade
})
class DemoLifted {
  readonly piece = input('');
  private readonly board = inject(DvPieceBoard);
  constructor() {
    queueMicrotask(() => this.board.lifted.set(this.piece() || null));
  }
}

/** O centro da Lógica: a regra ou a ação aberta, na forma escolhida, e a bandeja de peças nas telas largas. */
@Component({
  selector: 'dv-demo-logic',
  imports: [
    DemoActionBlocks,
    DemoLifted,
    DemoPalette,
    DemoRuleBlocks,
    DemoRulePhrase,
    DvButton,
    DvPieceBoard,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (rule(); as one) {
      <header class="head">
        <h2 class="dv-section">{{ one.name }}</h2>
        @if (form() !== 'ambas') {
          <div class="forms" role="group" aria-label="Forma da regra">
            <button
              dvButton
              dvSize="sm"
              type="button"
              [attr.aria-pressed]="form() === 'blocos'"
              (click)="formChange.emit('blocos')"
            >
              Blocos
            </button>
            <button
              dvButton
              dvSize="sm"
              type="button"
              [attr.aria-pressed]="form() === 'frase'"
              (click)="formChange.emit('frase')"
            >
              Frase
            </button>
          </div>
        }
      </header>
      <div class="work" [class]="'work--' + form()" dvPieceBoard>
        <dv-demo-lifted [piece]="lifted()" />
        @if (form() !== 'frase') {
          <div class="work__main">
            @if (form() === 'ambas') {
              <h3 class="dv-section">Em blocos</h3>
            }
            <dv-demo-rule-blocks [rule]="one" />
          </div>
        }
        @if (form() !== 'blocos') {
          <div class="work__main">
            @if (form() === 'ambas') {
              <h3 class="dv-section">Em frase</h3>
            }
            <dv-demo-rule-phrase [rule]="one" />
          </div>
        }
        @if (form() === 'blocos') {
          <dv-demo-palette class="work__tray" [rule]="one" />
        }
      </div>
    } @else if (action(); as one) {
      <header class="head">
        <h2 class="dv-section">{{ one.name }}</h2>
      </header>
      <p class="dv-note">{{ one.description }}</p>
      <dv-demo-action-blocks [action]="one" />
    } @else {
      <h2 class="dv-section">{{ other()?.name }}</h2>
      <p class="dv-note">
        {{ other()?.description }} Recursos e ficha continuam em formulário, como hoje: o protótipo
        não os redesenha.
      </p>
    }
  `,
  styles: `
    :host {
      display: grid;
      align-content: start;
      gap: var(--dv-space-4);
      min-width: 0;
    }
    .head,
    .forms {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--dv-space-2);
    }
    .head {
      justify-content: space-between;
    }
    [aria-pressed='true'] {
      box-shadow: var(--dv-frame-button-on-shadow);
    }
    .work {
      display: grid;
      gap: var(--dv-space-6);
    }
    .work__main {
      display: grid;
      align-content: start;
      gap: var(--dv-space-3);
      min-width: 0;
    }
    .work__tray {
      display: none;
    }
    @media (min-width: 64rem) {
      .work--blocos {
        grid-template-columns: minmax(0, 1fr) 15rem;
      }
      .work--ambas {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .work__tray {
        display: grid;
        position: sticky;
        top: calc(var(--dv-bar-height) + var(--dv-space-3));
        max-height: calc(100dvh - var(--dv-bar-height) - var(--dv-space-6));
        overflow-y: auto;
      }
    }
  `,
})
export class DemoLogic {
  readonly form = input<'blocos' | 'frase' | 'ambas'>('blocos');
  readonly lifted = input('');
  readonly formChange = output<'blocos' | 'frase'>();
  private readonly desk = inject(Desk);
  private readonly id = computed(() => this.desk.open().id);
  protected readonly rule = computed(() =>
    this.desk.open().kind === 'rule'
      ? this.desk.campaign().rules.find((r) => r.id === this.id())
      : undefined,
  );
  protected readonly action = computed(() =>
    this.desk.open().kind === 'action'
      ? this.desk.campaign().actions.find((a) => a.id === this.id())
      : undefined,
  );
  protected readonly other = computed(() =>
    [...this.desk.campaign().resources, ...this.desk.campaign().sheet].find(
      (one) => one.id === this.id(),
    ),
  );
}
