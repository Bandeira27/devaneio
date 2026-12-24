import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Injector,
  OnInit,
  ViewEncapsulation,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import type { Action, Rule } from '@contract/api_responses';
import { scopeOf, type Step } from '@shared/game/action-edit';
import {
  GROUP_MODES,
  MAX_SCREEN_DEPTH,
  nodeOf,
  withChildren,
  withMode,
  type GroupMode,
} from '@shared/game/condition-tree';
import type { RuleCondition } from '@shared/game/references';
import {
  fromLine,
  hasActor,
  type ConditionLine,
  type Effect,
  type Trigger,
} from '@shared/game/rule-edit';
import { DvBlank } from '@shared/ui/blank/blank';
import { DvButton } from '@shared/ui/button/button';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvIcon } from '@shared/ui/icon/icon';
import { ActionStep } from '../../features/editor/components/action-step';
import { RuleCondition as ConditionLineView } from '../../features/editor/components/rule-condition';
import { RuleEffect } from '../../features/editor/components/rule-effect';
import { RuleTrigger } from '../../features/editor/components/rule-trigger';
import { SYSTEM } from './campaign';
import { Desk } from './desk';
import { suggest, type Accepts, type Context, type Piece, type Suggestion } from './script-pieces';

let nextId = 0;

/** Onde uma linha nova entra: o que cabe ali, o recuo dela e como pô-la (devolve a chave da linha que nasceu). */
interface Spot {
  accepts: Accepts;
  depth: number;
  add: (piece: Piece) => string;
}

type Body =
  | { type: 'word'; word: string; text: string }
  | { type: 'on'; trigger: Trigger }
  | { type: 'condition'; line: ConditionLine }
  | { type: 'group'; mode: GroupMode }
  | { type: 'effect'; effect: Effect }
  | { type: 'step'; step: Step }
  | { type: 'other' };

/** Uma linha do roteiro. O que ela não tem (`edit`, `remove`...) não se faz nela. */
interface Line {
  key: string;
  depth: number;
  body: Body;
  spot: Spot;
  edit?: (value: unknown) => void;
  remove?: () => void;
  move?: (delta: -1 | 1) => void;
  /** A última linha de uma parte: o convite visível a acrescentar outra, para quem não conhece as teclas. */
  tail?: { key: string; label: string; spot: Spot };
  /** Por que não dá para apagar a linha. */
  stuck?: string;
}

/** O que o roteiro grava: uma regra, uma ação ou uma lista de condições. */
type Saved = Rule | Action | readonly RuleCondition[];

function isList(saved: Saved): saved is readonly RuleCondition[] {
  return Array.isArray(saved);
}

/** O que liga as condições da lista de fora: só faz falta quando há mais de uma. */
function joining(items: readonly RuleCondition[]): string {
  return items.length > 1 ? 'todas estas valerem:' : '';
}

/** As operações de uma lista de linhas; `min` é quantas ela precisa ter. */
function listOf<T>(items: readonly T[], save: (next: T[]) => void, min: number) {
  return {
    insert: (at: number, item: T) => save([...items.slice(0, at), item, ...items.slice(at)]),
    replace: (at: number, item: T) => save(items.map((one, i) => (i === at ? item : one))),
    remove: (at: number) =>
      items.length > min ? () => save(items.filter((_, i) => i !== at)) : undefined,
    move: (at: number) => (delta: -1 | 1) => {
      const to = at + delta;
      if (to >= 0 && to < items.length) {
        const next = [...items];
        [next[at], next[to]] = [next[to] as T, next[at] as T];
        save(next);
      }
    },
  };
}

/** A linha em branco: digita-se e escolhe-se entre as sugestões (setas e Enter, ou toque). */
@Component({
  selector: 'dv-demo-entry',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <input
      type="text"
      role="combobox"
      autocomplete="off"
      placeholder="escreva ou escolha…"
      aria-label="Linha nova"
      aria-autocomplete="list"
      aria-expanded="true"
      [attr.aria-controls]="id"
      [attr.aria-activedescendant]="options().length > 0 ? id + '-' + at() : null"
      [value]="query()"
      (input)="query.set(text($event)); at.set(0)"
      (keydown)="key($event)"
      (blur)="query() === '' && cancelled.emit(false)"
    />
    <ul role="listbox" aria-label="Sugestões" [id]="id">
      @for (option of options(); track option.label + option.reason; let i = $index) {
        <li
          role="option"
          tabindex="-1"
          [id]="id + '-' + i"
          [attr.aria-selected]="i === at()"
          [attr.aria-disabled]="option.piece === null || null"
          (mousedown)="$event.preventDefault()"
          (click)="pick(option)"
          (keydown.enter)="pick(option)"
        >
          {{ option.label }}
          @if (option.reason) {
            <small>{{ option.reason }}</small>
          }
        </li>
      }
    </ul>
    @if (options().length === 0) {
      <p class="dv-note" role="status">Nada parecido. Tente o nome de um local, NPC ou recurso.</p>
    }
  `,
  styles: `
    :host {
      display: grid;
      max-width: var(--dv-measure-table);
    }
    input {
      width: 100%;
      min-height: var(--dv-control-height);
      padding: 0 var(--dv-space-2);
      border: 0;
      border-bottom: var(--dv-border-width-strong) solid var(--dv-accent);
      background: var(--dv-surface-2);
      color: var(--dv-text);
      font: inherit;
    }
    ul {
      max-height: 18rem;
      margin: 0;
      padding: var(--dv-space-1);
      overflow-y: auto;
      border: var(--dv-border-width) solid var(--dv-line);
      background: var(--dv-surface-3);
      list-style: none;
    }
    li {
      padding: var(--dv-space-1) var(--dv-space-2);
      cursor: pointer;
    }
    li[aria-selected='true'] {
      background: var(--dv-selection);
    }
    li[aria-disabled] {
      color: var(--dv-text-muted);
      cursor: not-allowed;
    }
    small {
      display: block;
      color: var(--dv-warn);
      font-size: var(--dv-text-note);
    }
    @media (pointer: coarse) {
      input,
      li {
        min-height: var(--dv-touch);
      }
      li {
        display: grid;
        align-content: center;
      }
    }
  `,
})
class DemoEntry implements OnInit {
  readonly context = input.required<Context>();
  readonly typed = input('');
  readonly picked = output<Piece>();
  /** Desistiu; `true` se foi pelo teclado (o foco volta à linha de cima). */
  readonly cancelled = output<boolean>();

  protected readonly text = fieldValue;
  protected readonly id = `dv-demo-entry-${nextId++}`;
  protected readonly query = signal('');
  protected readonly at = signal(0);
  protected readonly options = computed(() => suggest(this.context(), this.query()));

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    afterNextRender(() => host.querySelector('input')?.focus());
  }

  ngOnInit(): void {
    this.query.set(this.typed());
  }

  protected pick(option: Suggestion | undefined): void {
    if (option?.piece) {
      this.picked.emit(option.piece);
    }
  }

  protected key(event: KeyboardEvent): void {
    const count = this.options().length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      this.at.update((at) => (count === 0 ? 0 : (at + delta + count) % count));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.pick(this.options()[this.at()]);
    } else if (event.key === 'Escape' || (event.key === 'Backspace' && this.query() === '')) {
      event.preventDefault();
      this.cancelled.emit(true);
    }
    event.stopPropagation(); // as teclas da linha em branco não são as do roteiro
  }
}

/**
 * Uma regra ou uma ação como roteiro: linhas numeradas com recuo, que parecem código. As partes marcadas se trocam com um
 * clique (são as lacunas de hoje) e uma linha nova se escreve com sugestões. O número é o cabo da linha: nele valem Enter
 * (linha nova), Apagar, Alt com as setas (mover) e as setas (andar); tocar nele mostra os mesmos comandos em botões.
 */
@Component({
  selector: 'dv-demo-script',
  host: { '(keydown)': 'key($event)' },
  imports: [
    ActionStep,
    ConditionLineView,
    DemoEntry,
    DvBlank,
    DvButton,
    DvIcon,
    RuleEffect,
    RuleTrigger,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // As lacunas são componentes de verdade: aqui elas perdem a seta e o fundo, para a linha ler como código.
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="script">
      <ol class="script__lines">
        @for (line of lines(); track line.key; let i = $index) {
          <li
            class="script__line"
            [class.script__line--on]="line.key === current()"
            [attr.data-key]="line.key"
          >
            <button
              type="button"
              class="script__number"
              [attr.aria-label]="'Linha ' + (i + 1)"
              [attr.aria-expanded]="line.key === current()"
              [attr.tabindex]="line.key === current() || (current() === '' && i === 0) ? 0 : -1"
              (click)="current.set(line.key === current() ? '' : line.key)"
              (keydown)="lineKey($event, line, i)"
            >
              {{ i + 1 }}
            </button>
            <div class="script__body" [style.--depth]="line.depth">
              @let body = line.body;
              @switch (body.type) {
                @case ('word') {
                  <p>
                    <strong
                      [class]="
                        'script__word script__word--' + (conditions() ? 'quando' : body.word)
                      "
                      >{{ body.word }}</strong
                    >
                    {{ body.text }}
                  </p>
                }
                @case ('on') {
                  <div class="script__flow">
                    <strong class="script__word script__word--quando">quando</strong>
                    <dv-rule-trigger
                      [trigger]="$any(body).trigger"
                      [vocabulary]="desk.words()"
                      (edited)="line.edit?.($event)"
                    />
                  </div>
                }
                @case ('group') {
                  <div class="script__flow">
                    <dv-blank
                      label="Como se juntam"
                      [options]="modes"
                      [value]="$any(body).mode"
                      (valueChange)="line.edit?.($event)"
                    />
                    <span>{{ $any(body).mode.endsWith('all') ? 'valerem:' : 'valer:' }}</span>
                  </div>
                }
                @case ('condition') {
                  <dv-rule-condition
                    [line]="$any(body).line"
                    [actor]="actor()"
                    [vocabulary]="desk.words()"
                    (edited)="line.edit?.($event)"
                  />
                }
                @case ('effect') {
                  <dv-rule-effect
                    [effect]="$any(body).effect"
                    [actor]="actor()"
                    [campaign]="desk.campaign()"
                    [vocabulary]="desk.words()"
                    (edited)="line.edit?.($event)"
                  />
                }
                @case ('step') {
                  <dv-action-step
                    [step]="$any(body).step"
                    [scope]="scope()!"
                    [campaign]="desk.campaign()"
                    [vocabulary]="desk.words()"
                    [difficulties]="difficulties"
                    (edited)="line.edit?.($event)"
                  />
                }
                @default {
                  <p>(combinação feita no arquivo)</p>
                }
              }
              @if (line.key === current()) {
                <div class="script__tools" role="group" [attr.aria-label]="'Linha ' + (i + 1)">
                  <button dvButton dvSize="sm" type="button" (click)="write(line)">
                    <dv-icon name="add" size="sm" />Linha abaixo
                  </button>
                  @if (line.move) {
                    <button
                      dvButton
                      dvSize="sm"
                      type="button"
                      aria-label="Subir a linha"
                      (click)="act(line.move, -1)"
                    >
                      <dv-icon name="up" size="sm" />
                    </button>
                    <button
                      dvButton
                      dvSize="sm"
                      type="button"
                      aria-label="Descer a linha"
                      (click)="act(line.move, 1)"
                    >
                      <dv-icon name="down" size="sm" />
                    </button>
                  }
                  @if (line.remove) {
                    <button dvButton="danger" dvSize="sm" type="button" (click)="erase(line, i)">
                      <dv-icon name="trash" size="sm" />Apagar
                    </button>
                  } @else if (line.stuck) {
                    <span class="dv-note">{{ line.stuck }}</span>
                  }
                </div>
              }
            </div>
          </li>
          @if (writing() === line.key) {
            <li class="script__line script__line--on">
              <span class="script__number" aria-hidden="true">+</span>
              <div class="script__body" [style.--depth]="line.spot.depth">
                <dv-demo-entry
                  [context]="contextOf(line.spot)"
                  [typed]="typed()"
                  (picked)="place(line.spot, $event)"
                  (cancelled)="cancel(line.key, $event)"
                />
              </div>
            </li>
          }
          @if (line.tail; as tail) {
            @if (writing() === tail.key) {
              <li class="script__line script__line--on">
                <span class="script__number" aria-hidden="true">+</span>
                <div class="script__body" [style.--depth]="tail.spot.depth">
                  <dv-demo-entry
                    [context]="contextOf(tail.spot)"
                    [typed]="typed()"
                    (picked)="place(tail.spot, $event)"
                    (cancelled)="cancel(line.key, $event)"
                  />
                </div>
              </li>
            } @else {
              <li class="script__line">
                <span class="script__number" aria-hidden="true"></span>
                <div class="script__body" [style.--depth]="tail.spot.depth">
                  <button type="button" class="script__add" (click)="writeAt(tail.key)">
                    + {{ tail.label }}
                  </button>
                </div>
              </li>
            }
          }
        }
      </ol>
      <div class="script__foot">
        @if (!conditions() || past().length > 0) {
          <button
            dvButton
            dvSize="sm"
            type="button"
            [disabled]="past().length === 0"
            (click)="undo()"
          >
            <dv-icon name="undo" size="sm" />Desfazer
          </button>
        }
        @if (!conditions()) {
          <p class="dv-note script__keys">
            No número da linha: <kbd>Enter</kbd> escreve embaixo, <kbd>Backspace</kbd> apaga,
            <kbd>Alt</kbd> + <kbd>↑</kbd> <kbd>↓</kbd> move. <kbd>Ctrl</kbd> + <kbd>Z</kbd> desfaz.
          </p>
          <p class="dv-note script__touch">Toque no número da linha para mexer nela.</p>
        }
      </div>
    </div>
  `,
  styles: `
    .script {
      display: grid;
      gap: var(--dv-space-3);
    }
    .script__lines {
      margin: 0;
      padding: var(--dv-space-2) 0;
      background: var(--dv-surface-1);
      list-style: none;
    }
    .script__line {
      display: grid;
      grid-template-columns: 2.75rem minmax(0, 1fr);
      align-items: start;
    }
    .script__line--on {
      background: var(--dv-surface-2);
    }
    .script__number {
      min-height: var(--dv-control-height);
      padding: 0 var(--dv-space-2);
      border: 0;
      background: transparent;
      color: var(--dv-text-muted);
      font: inherit;
      font-size: var(--dv-text-note);
      line-height: var(--dv-control-height);
      text-align: end;
      cursor: pointer;
    }
    .script__line--on .script__number {
      color: var(--dv-accent);
    }
    /* O recuo é a estrutura: um fio por nível, como num editor de código. */
    .script__body {
      --step: 1.75rem;
      min-height: var(--dv-control-height);
      margin-inline-start: calc(var(--depth) * var(--step));
      padding: var(--dv-space-1) var(--dv-space-3) var(--dv-space-1) 0;
    }
    .script__body[style*='--depth: 0'] {
      margin-inline-start: 0;
    }
    .script__body p {
      margin: 0;
    }
    .script__flow {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0 var(--dv-space-2);
    }
    .script__word {
      font-weight: var(--dv-weight-regular);
    }
    .script__word--quando {
      color: var(--dv-amber);
    }
    .script__word--se {
      color: var(--dv-dusk);
    }
    .script__word--então {
      color: var(--dv-clay);
    }
    .script__add {
      min-height: var(--dv-control-height-sm);
      padding: 0 var(--dv-space-1);
      border: 0;
      background: transparent;
      color: var(--dv-text-muted);
      font: inherit;
      cursor: pointer;
    }
    .script__add:hover {
      color: var(--dv-accent);
    }
    .script__tools {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--dv-space-2);
      padding: var(--dv-space-2) 0;
    }
    .script__foot {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--dv-space-3);
    }
    .script__touch {
      display: none;
    }
    .script kbd {
      padding: 0 var(--dv-space-1);
      border: var(--dv-border-width) solid var(--dv-line);
      font: inherit;
    }
    .script__lines dv-blank .blank:not(.blank--invalid) {
      margin-bottom: 0;
      border-bottom-width: var(--dv-border-width);
      background: transparent;
    }
    .script__lines dv-blank .blank .blank__caret {
      display: none;
    }
    @media (hover: hover) {
      .script__lines dv-blank .blank:hover {
        background: var(--dv-surface-3);
      }
      .script__number:hover {
        color: var(--dv-text);
      }
    }
    @media (max-width: 40rem) {
      .script__body {
        --step: 1rem;
      }
    }
    @media (pointer: coarse) {
      .script__add,
      .script__number {
        min-height: var(--dv-touch);
      }
      .script__keys {
        display: none;
      }
      .script__touch {
        display: block;
      }
    }
  `,
})
export class DemoScript implements OnInit {
  readonly rule = input<Rule>();
  readonly action = input<Action>();
  /** Só condições (as de um marco ou fato), com o começo da frase em `head` e o que vale sem nenhuma em `empty`. */
  readonly conditions = input<readonly RuleCondition[]>();
  readonly head = input('');
  readonly empty = input('');
  readonly ownBeatId = input('');
  readonly conditionsChange = output<readonly RuleCondition[]>();
  /** A linha embaixo da qual a story já abre escrevendo, e o que já está digitado. */
  readonly writeAfter = input('');
  readonly typed = input('');

  protected readonly desk = inject(Desk);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly view = inject(ChangeDetectorRef);
  // Tudo que é da linha ou do histórico recomeça ao abrir outro item: desfazer nunca grava num item o que era de outro.
  private readonly item = computed(() => this.desk.open().id);
  protected readonly current = linkedSignal({ source: this.item, computation: () => '' });
  protected readonly writing = linkedSignal({ source: this.item, computation: () => '' });
  protected readonly past = linkedSignal<string, Saved[]>({
    source: this.item,
    computation: () => [],
  });
  protected readonly modes = GROUP_MODES.map((m) => ({
    value: m.mode,
    label: m.label,
    hint: m.hint,
  }));
  protected readonly difficulties = SYSTEM.difficulties.map((d) => ({
    value: d.id,
    label: d.name,
  }));
  protected readonly actor = computed(() => {
    const rule = this.rule();
    return rule !== undefined && hasActor(rule.on, SYSTEM.events_with_actor);
  });
  protected readonly scope = computed(() => {
    const action = this.action();
    return action ? scopeOf(action) : null;
  });
  protected readonly lines = computed<Line[]>(() => {
    const rule = this.rule();
    const action = this.action();
    if (rule) {
      return this.withTails(rule, this.ruleLines(rule));
    }
    return action ? this.actionLines(action) : this.listLines(this.conditions() ?? []);
  });

  ngOnInit(): void {
    this.writing.set(this.writeAfter());
  }

  private save(next: Saved): void {
    const now = this.rule() ?? this.action() ?? this.conditions();
    if (now) {
      this.past.update((past) => [...past, now]);
    }
    this.store(next);
  }
  private store(next: Saved): void {
    if (isList(next)) {
      this.conditionsChange.emit(next);
    } else if ('on' in next) {
      this.desk.setRule(next);
    } else {
      this.desk.setAction(next);
    }
  }

  /** Uma lista de condições sozinha: a cabeça ("começa quando") e as linhas dela. */
  private listLines(items: readonly RuleCondition[]): Line[] {
    const save = (next: RuleCondition[]): void => this.save(next);
    const at = (index: number): Spot => ({
      accepts: 'condition',
      depth: 1,
      add: (piece) => {
        listOf(items, save, 0).insert(index, piece as RuleCondition);
        return `w.${index}`;
      },
    });
    const text = items.length === 0 ? `(${this.empty()})` : joining(items);
    const lines: Line[] = [
      { key: 'if', depth: 0, body: { type: 'word', word: this.head(), text }, spot: at(0) },
      ...this.conditionLines(items, 'w', 1, 0, save),
    ];
    const tail = { key: 'tail.if', label: 'condição', spot: at(items.length) };
    return lines.map((line, i) => (i === lines.length - 1 ? { ...line, tail } : line));
  }

  /** Põe o "+ condição" no fim do "se" e o "+ efeito" no fim da regra. */
  private withTails(rule: Rule, lines: Line[]): Line[] {
    const lastIf = lines.findIndex((l) => l.key === 'then') - 1;
    const condition: Spot = {
      accepts: 'condition',
      depth: 1,
      add: (piece) => {
        this.save({ ...rule, when: [...rule.when, piece as RuleCondition] });
        return `w.${rule.when.length}`;
      },
    };
    return lines.map((line, i) =>
      i === lastIf
        ? { ...line, tail: { key: 'tail.if', label: 'condição', spot: condition } }
        : i === lines.length - 1
          ? { ...line, tail: { key: 'tail.then', label: 'efeito', spot: line.spot } }
          : line,
    );
  }

  private ruleLines(rule: Rule): Line[] {
    const when = listOf<RuleCondition>(rule.when, (next) => this.save({ ...rule, when: next }), 0);
    const first: Spot = {
      accepts: 'condition',
      depth: 1,
      add: (piece) => {
        when.insert(0, piece as RuleCondition);
        return 'w.0';
      },
    };
    const effects = listOf<Effect>(
      rule.do,
      (next) => this.save({ ...rule, do: next as Rule['do'] }),
      1,
    );
    const effectSpot = (at: number): Spot => ({
      accepts: 'effect',
      depth: 1,
      add: (piece) => {
        effects.insert(at, piece as Effect);
        return `d.${at}`;
      },
    });
    return [
      {
        key: 'on',
        depth: 0,
        body: { type: 'on', trigger: rule.on },
        spot: first,
        edit: (on) => this.save({ ...rule, on: on as Trigger }),
        stuck: 'Toda regra começa por um evento.',
      },
      {
        key: 'if',
        depth: 0,
        body: {
          type: 'word',
          word: 'se',
          text: rule.when.length === 0 ? '(sempre)' : joining(rule.when),
        },
        spot: first,
      },
      ...this.conditionLines(rule.when, 'w', 1, 0, (next) => this.save({ ...rule, when: next })),
      {
        key: 'then',
        depth: 0,
        body: { type: 'word', word: 'então', text: '' },
        spot: effectSpot(0),
      },
      ...rule.do.map((effect, i): Line => ({
        key: `d.${i}`,
        depth: 1,
        body: { type: 'effect', effect },
        spot: effectSpot(i + 1),
        edit: (next) => effects.replace(i, next as Effect),
        remove: effects.remove(i),
        move: effects.move(i),
        stuck: 'Toda regra precisa de um efeito.',
      })),
    ];
  }

  private conditionLines(
    items: readonly RuleCondition[],
    base: string,
    depth: number,
    min: number,
    save: (next: RuleCondition[]) => void,
  ): Line[] {
    const list = listOf(items, save, min);
    return items.flatMap((item, i): Line[] => {
      const node = nodeOf(item);
      const key = `${base}.${i}`;
      const after: Spot = {
        accepts: 'condition',
        depth,
        add: (piece) => {
          list.insert(i + 1, piece as RuleCondition);
          return `${base}.${i + 1}`;
        },
      };
      const common = {
        key,
        depth,
        remove: list.remove(i),
        move: list.move(i),
        stuck: 'É a última do grupo: apague o grupo.',
      };
      if (node.type === 'line') {
        const line = node.line;
        return [
          {
            ...common,
            body: { type: 'condition', line },
            spot: after,
            edit: (next) => list.replace(i, fromLine(next as ConditionLine)),
          },
        ];
      }
      if (node.type === 'group' && depth <= MAX_SCREEN_DEPTH) {
        const inside = (next: RuleCondition[]): void => list.replace(i, withChildren(item, next));
        return [
          {
            ...common,
            body: { type: 'group', mode: node.mode },
            spot: {
              accepts: 'condition',
              depth: depth + 1,
              add: (piece) => {
                inside([piece as RuleCondition, ...node.of]);
                return `${key}.0`;
              },
            },
            edit: (mode) => list.replace(i, withMode(item, mode as GroupMode)),
          },
          ...this.conditionLines(node.of, key, depth + 1, 1, inside),
        ];
      }
      return [{ ...common, body: { type: 'other' }, spot: after }];
    });
  }

  private actionLines(action: Action): Line[] {
    const save = (next: Step[]): void => this.save({ ...action, steps: next as Action['steps'] });
    return [
      {
        key: 'on',
        depth: 0,
        body: { type: 'word', word: 'quando', text: `alguém usar ${action.name}:` },
        spot: this.stepSpot(action.steps, save, 's', 0, 1, 'step'),
      },
      ...this.stepLines(action.steps, save, 's', 1, 1, 'step'),
    ];
  }

  private stepSpot(
    items: readonly Step[],
    save: (next: Step[]) => void,
    base: string,
    at: number,
    depth: number,
    accepts: 'step' | 'leaf',
  ): Spot {
    return {
      accepts,
      depth,
      add: (piece) => {
        listOf(items, save, 0).insert(at, piece as Step);
        return `${base}.${at}`;
      },
    };
  }

  private stepLines(
    items: readonly Step[],
    save: (next: Step[]) => void,
    base: string,
    depth: number,
    min: number,
    accepts: 'step' | 'leaf',
  ): Line[] {
    const list = listOf(items, save, min);
    return items.flatMap((step, i): Line[] => {
      const key = `${base}.${i}`;
      const line: Line = {
        key,
        depth,
        body: { type: 'step', step },
        spot: this.stepSpot(items, save, base, i + 1, depth, accepts),
        edit: (next) => list.replace(i, next as Step),
        remove: list.remove(i),
        move: list.move(i),
        stuck: 'Toda ação precisa de um passo.',
      };
      if (step.effect !== 'check') {
        return [line];
      }
      return [
        line,
        ...(['on_pass', 'on_fail'] as const).flatMap((branch): Line[] => {
          const leaves = step[branch] as Step[];
          const inside = (next: Step[]): void =>
            list.replace(i, { ...step, [branch]: next } as Step);
          const at = `${key}.${branch}`;
          return [
            {
              key: at,
              depth: depth + 1,
              body: {
                type: 'word',
                word: 'se',
                text:
                  (branch === 'on_pass' ? 'passar:' : 'falhar:') +
                  (leaves.length === 0 ? ' (nada acontece)' : ''),
              },
              spot: this.stepSpot(leaves, inside, at, 0, depth + 2, 'leaf'),
            },
            ...this.stepLines(leaves, inside, at, depth + 2, 0, 'leaf'),
          ];
        }),
      ];
    });
  }

  protected contextOf(spot: Spot): Context {
    return {
      accepts: spot.accepts,
      choices: this.desk.choices(),
      actor: this.action() ? this.action()?.role === 'action' : this.actor(),
      trigger: this.rule()?.on,
      action: this.action(),
      scope: this.scope(),
      ownBeatId: this.ownBeatId(),
    };
  }

  protected write(line: Line): void {
    this.writeAt(line.key);
  }
  protected writeAt(key: string): void {
    this.current.set('');
    this.writing.set(key);
    // Desenha e foca já: esperar o próximo quadro perderia as primeiras letras de quem digita logo depois do Enter.
    this.view.detectChanges();
    this.host.nativeElement.querySelector<HTMLElement>('dv-demo-entry input')?.focus();
  }

  protected place(spot: Spot, piece: Piece): void {
    const key = spot.add(piece);
    this.writing.set('');
    this.current.set('');
    this.focus(key, '.script__body button, .script__body input');
  }

  protected cancel(key: string, byKey: boolean): void {
    this.writing.set('');
    if (byKey) {
      this.focus(key, '.script__number');
    }
  }

  protected act(move: (delta: -1 | 1) => void, delta: -1 | 1): void {
    const at = this.current();
    const next = at.replace(/\d+$/, (n) => String(Number(n) + delta));
    move(delta);
    if (this.lines().some((l) => l.key === next)) {
      this.current.set(next);
      this.focus(next, '.script__number');
    }
  }

  protected erase(line: Line, index: number): void {
    if (line.remove) {
      line.remove();
      const next = this.lines()[Math.min(index, this.lines().length - 1)]?.key ?? 'on';
      this.current.set(next);
      this.focus(next, '.script__number');
    }
  }

  /** Desfazer volta só as linhas: o nome ou a descrição mudados depois, fora do roteiro, ficam. */
  private onlyLines(last: Saved): Saved {
    const rule = this.rule();
    const action = this.action();
    if (rule && 'on' in last) {
      return { ...rule, on: last.on, when: last.when, do: last.do };
    }
    return action && 'steps' in last ? { ...action, steps: last.steps } : last;
  }

  protected undo(): void {
    const last = this.past().at(-1);
    if (last) {
      this.past.update((past) => past.slice(0, -1));
      this.store(this.onlyLines(last));
    }
  }

  /**
   * As teclas que valem no roteiro inteiro: Ctrl+Z desfaz e, num campo de número, Enter abre a linha de baixo (nas
   * lacunas, Enter abre as escolhas).
   */
  protected key(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    const typing = target instanceof HTMLInputElement;
    if (!typing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      this.undo();
    } else if (typing && event.key === 'Enter') {
      const key = target.closest<HTMLElement>('[data-key]')?.dataset['key'];
      const line = this.lines().find((l) => l.key === key);
      if (line) {
        event.preventDefault();
        this.write(line);
      }
    }
  }

  protected lineKey(event: KeyboardEvent, line: Line, index: number): void {
    const delta = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (event.key === 'Enter') {
      event.preventDefault();
      this.write(line);
    } else if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      this.erase(line, index);
    } else if (delta !== 0) {
      event.preventDefault();
      if (event.altKey) {
        this.current.set(line.key);
        if (line.move) {
          this.act(line.move, delta);
        }
      } else {
        const next = this.lines()[index + delta]?.key;
        if (next) {
          this.current.set(next);
          this.focus(next, '.script__number');
        }
      }
    }
  }

  private focus(key: string, selector: string): void {
    afterNextRender(
      () =>
        this.host.nativeElement
          .querySelector(`[data-key="${key}"]`)
          ?.querySelector<HTMLElement>(selector)
          ?.focus(),
      { injector: this.injector },
    );
  }
}
