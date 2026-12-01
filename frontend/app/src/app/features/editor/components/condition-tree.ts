import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  model,
} from '@angular/core';
import {
  GROUP_MODES,
  MAX_SCREEN_DEPTH,
  groupOf,
  nodeOf,
  withChildren,
  withMode,
  type GroupMode,
} from '@shared/game/condition-tree';
import type { RuleCondition as Condition } from '@shared/game/references';
import {
  conditionChoices,
  fromLine,
  newCondition,
  type Choices,
  type ConditionKind,
  type ConditionLine,
} from '@shared/game/rule-edit';
import { DvBlank } from '@shared/ui/blank/blank';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { EditorStore } from '../editor.store';
import { RuleCondition as ConditionLineView } from './rule-condition';
import type { RuleVocabulary } from './rule-vocabulary';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';

/**
 * Uma lista de condições montada por lacunas, com grupos: cada condição é uma linha ("o grupo estiver em [Vila ▾]") e
 * cada grupo, uma cabeça ("[ao menos uma destas ▾] valer:") com outra lista recuada dentro. Serve ao "se" das regras e
 * às condições de marcos e fatos. `conditions` é de duas vias.
 *
 * - `actor`: se "essa pessoa" vale (só no "se" de uma regra cujo gatilho afeta alguém).
 * - `depth`: o nível desta lista (1 é a de fora); "+ grupo" só até `MAX_SCREEN_DEPTH`, e um grupo mais fundo, vindo do
 *   arquivo, aparece só para ler.
 * - `required`: a lista é de um grupo e precisa de uma condição (o servidor recusa grupo vazio): a última não sai.
 * - `empty`: o que dizer da lista de fora vazia ("Sempre", "Só o anfitrião move").
 * - `label`: o nome da lista, quando ela não tem um título por perto (marcos e fatos).
 * - `path`: onde a lista mora na campanha (`beats.0.activate_when`), para o erro do servidor aparecer na linha.
 *
 * Foco: depois de acrescentar, vai à primeira lacuna da linha nova; depois de tirar, ao × da linha que ocupou o lugar,
 * ou ao "+ condição" se era a última.
 */
@Component({
  selector: 'dv-condition-tree',
  imports: [DvTooltip, ConditionLineView, DvBlank, DvButton, DvIcon, NgTemplateOutlet],
  templateUrl: './condition-tree.html',
  styleUrl: './condition-tree.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConditionTree {
  readonly conditions = model.required<readonly Condition[]>();
  readonly vocabulary = input.required<RuleVocabulary>();
  readonly choices = input.required<Choices>();
  readonly actor = input(false);
  readonly depth = input(1);
  readonly required = input(false);
  readonly empty = input('');
  readonly path = input('');
  /** O nome da lista ("Condições para começar"), dito acima dela e dado ao grupo para o leitor de tela. */
  readonly label = input('');
  /** O marco dono da lista (nas condições de um marco): "marco concluído" nunca nasce apontando para ele. */
  readonly ownBeatId = input('');

  protected readonly store = inject(EditorStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  protected readonly nodeOf = nodeOf;
  protected readonly maxDepth = MAX_SCREEN_DEPTH;
  protected readonly modes = GROUP_MODES.map((m) => ({
    value: m.mode,
    label: m.label,
    hint: m.hint,
  }));
  protected readonly groupModes = GROUP_MODES.map((m) => ({
    value: m.mode,
    label: `Um grupo de “${m.label}”`,
    hint: m.hint,
  }));
  protected readonly kinds = computed(() =>
    conditionChoices(this.choices(), this.ownBeatId()).map((c) => ({
      value: c.kind,
      label: c.label,
      disabled: c.reason !== '',
      hint: c.reason || undefined,
    })),
  );
  /** Esta lista é de um grupo e só tem uma condição: ela não sai (tira-se o grupo). */
  protected readonly lastOfGroup = computed(
    () => this.required() && this.conditions().length === 1,
  );
  protected readonly noteId = `dv-condition-tree-${nextId++}`;

  /** "valer" ou "valerem", conforme o modo ("ao menos uma destas valer", "todas estas valerem"). */
  protected verb(mode: GroupMode): string {
    return mode === 'all' || mode === 'notall' ? 'valerem' : 'valer';
  }

  /** Onde a lista de dentro de um grupo mora (`….2.of`, ou `….2.condition.of` num "nenhuma"/"nem todas"). */
  protected childPath(index: number, mode: GroupMode): string {
    const inner = mode === 'none' || mode === 'notall' ? 'condition.of' : 'of';
    return this.path() ? `${this.path()}.${index}.${inner}` : '';
  }

  /** O erro do servidor numa linha (só nas linhas: o de um grupo aparece nas linhas dele). */
  protected lineError(index: number): string {
    return this.path() ? this.store.errorAt(`${this.path()}.${index}`) : '';
  }

  private set(next: readonly Condition[]): void {
    this.conditions.set(next);
  }

  protected setLine(index: number, line: ConditionLine): void {
    this.set(this.conditions().map((c, i) => (i === index ? fromLine(line) : c)));
  }

  protected setMode(index: number, mode: string): void {
    this.set(this.conditions().map((c, i) => (i === index ? withMode(c, mode as GroupMode) : c)));
  }

  protected setChildren(index: number, of: readonly Condition[]): void {
    this.set(this.conditions().map((c, i) => (i === index ? withChildren(c, of) : c)));
  }

  protected addCondition(kind: string): void {
    const line = newCondition(
      kind as ConditionKind,
      this.choices(),
      this.actor(),
      this.ownBeatId(),
    );
    this.set([...this.conditions(), fromLine(line)]);
    this.focusLater(this.conditions().length - 1, 'button.blank, input');
  }

  /** Um grupo nasce com uma condição dentro (o servidor recusa grupo vazio): a primeira que dá para montar. */
  protected addGroup(mode: string): void {
    const kind =
      conditionChoices(this.choices(), this.ownBeatId()).find((c) => c.reason === '')?.kind ??
      'turn_at_least';
    const first = fromLine(newCondition(kind, this.choices(), this.actor(), this.ownBeatId()));
    this.set([...this.conditions(), groupOf(mode as GroupMode, [first])]);
    this.focusLater(this.conditions().length - 1, 'button.blank');
  }

  /**
   * Tira a condição da posição. Um grupo (com tudo dentro) ou uma combinação feita no arquivo some com mais coisa do
   * que se vê numa linha: a tira oferece desfazer.
   */
  protected remove(index: number): void {
    if (this.lastOfGroup()) {
      return;
    }
    const removed = this.conditions()[index];
    const node = removed === undefined ? null : nodeOf(removed);
    const before = this.store.campaign();
    this.set(this.conditions().filter((_, i) => i !== index));
    if (before !== null && node !== null && node.type !== 'line') {
      const count = node.type === 'group' ? node.of.length : 0;
      this.store.offerUndo(
        node.type === 'group'
          ? `Grupo tirado, com ${count === 1 ? 'a condição' : `as ${count} condições`} dele.`
          : 'Combinação tirada.',
        before,
      );
    }
    // O × da linha que ocupou o lugar (num grupo, o da cabeça dele), não o de uma condição de dentro.
    this.focusLater(
      index,
      ':scope > .row__remove, :scope > .row__body > .group > .group__head .row__remove',
    );
  }

  /** Depois de desenhar, o foco vai a `selector` na linha `row` desta lista; sem ela, ao "+ condição" desta lista. */
  private focusLater(row: number, selector: string): void {
    afterNextRender(
      () => {
        const root = this.host.nativeElement;
        const line = root.querySelectorAll(':scope > .rows > .row')[row];
        const target =
          line?.querySelector<HTMLElement>(selector) ??
          root.querySelector<HTMLElement>(':scope > .rows > .adds button');
        target?.focus();
      },
      { injector: this.injector },
    );
  }
}

let nextId = 0;
