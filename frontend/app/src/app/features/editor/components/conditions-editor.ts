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
  CONDITION_KINDS,
  RESOURCE_HOLDERS,
  conditionTarget,
  defaultCondition,
  describeCombined,
  isEditable,
  withHolder,
  withTarget,
  withValue,
  type Condition,
  type ConditionKind,
  type EditableCondition,
  type ResourceCondition,
  type ResourceHolder,
} from '@shared/game/campaign-edit';
import { DvButton } from '@shared/ui/button/button';
import { focusElement, isFocusFree } from '@shared/ui/focus';
import { DvSelect, type SelectOption } from '@shared/ui/select/select';
import { DvStepper } from '@shared/ui/stepper/stepper';
import { EditorStore } from '../editor.store';
import { DvIcon } from '../../../shared/ui/icon/icon';

const KINDS: SelectOption[] = CONDITION_KINDS.map((k) => ({ value: k.kind, label: k.label }));
const RESOURCE_EMPTY =
  'O sistema de regras e a campanha não têm recurso que todos vejam (vida, estresse...). Só esses podem ' +
  'disparar um marco ou um fato.';
const HOLDERS: SelectOption[] = RESOURCE_HOLDERS.map((h) => ({ value: h.who, label: h.label }));

/**
 * As condições de um marco ou de um fato, em linhas: o tipo (lista fechada), o que ele cita (um item que existe:
 * local, NPC, marco ou habilidade do sistema) ou o número do turno. Nas de recurso, também de quem (algum personagem,
 * todos ou um NPC) e o limite, preso à faixa do recurso; só os recursos que todos veem entram na lista (o validador
 * recusa os outros, que o marco revelaria). Todas as condições da lista precisam valer. Trocar o tipo recomeça a
 * condição no primeiro item que existe. Condições combinadas (`any`, `all`, `not`) vêm do arquivo: aparecem numa frase
 * com o que têm dentro, ficam como estão ao gravar e só se removem. Quem muda a lista é o pai (`conditions` é de duas
 * vias).
 */
@Component({
  selector: 'dv-conditions-editor',
  imports: [DvIcon, DvButton, DvSelect, DvStepper],
  templateUrl: './conditions-editor.html',
  styleUrl: './conditions-editor.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConditionsEditor {
  /** O título do bloco ("Para ativar"). */
  readonly label = input.required<string>();
  /** O que a lista vazia significa. */
  readonly hint = input('');
  /** Onde a lista está (`beats.0.activate_when`), para achar os erros de cada condição. */
  readonly path = input.required<string>();
  /** De quem é a lista ("marco Chegada"), para os botões repetidos terem nome próprio. */
  readonly owner = input('');
  /** O marco dono da lista: ele não pode depender da própria conclusão. */
  readonly ownBeatId = input('');
  readonly conditions = model.required<readonly Condition[]>();

  protected readonly store = inject(EditorStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  protected readonly kinds = KINDS;
  protected readonly holders = HOLDERS;
  protected readonly target = conditionTarget;
  protected readonly locations = computed<SelectOption[]>(() =>
    (this.store.campaign()?.locations ?? []).map((l) => ({ value: l.id, label: l.name || l.id })),
  );
  protected readonly npcs = computed<SelectOption[]>(() =>
    (this.store.campaign()?.npcs ?? []).map((n) => ({ value: n.id, label: n.name || n.id })),
  );
  protected readonly beats = computed<SelectOption[]>(() =>
    (this.store.campaign()?.beats ?? [])
      .filter((b) => b.id !== this.ownBeatId())
      .map((b) => ({ value: b.id, label: b.title || b.id })),
  );
  protected readonly skills = computed<SelectOption[]>(() =>
    (this.store.rules()?.skills ?? []).map((s) => ({ value: s.id, label: s.name })),
  );
  /** Os recursos do sistema e da campanha (para nomear); só os que todos veem entram nas opções. */
  private readonly allResources = computed(() => [
    ...(this.store.rules()?.resources ?? []),
    ...(this.store.campaign()?.resources ?? []),
  ]);
  private readonly publicResources = computed(() =>
    this.allResources().filter((r) => r.visible_to === 'all'),
  );
  protected readonly resources = computed<SelectOption[]>(() =>
    this.publicResources().map((r) => ({ value: r.id, label: r.name || r.id })),
  );

  protected add(): void {
    const campaign = this.store.campaign();
    if (campaign !== null) {
      const next = defaultCondition(
        'at_location',
        campaign,
        this.skillIds(),
        this.ownBeatId(),
        this.resourceIds(),
      );
      this.conditions.update((list) => [...list, next]);
      this.focusAfterRender(() => this.rows().at(-1)?.querySelector<HTMLElement>('select'));
    }
  }

  protected remove(index: number): void {
    this.conditions.update((list) => list.filter((_, i) => i !== index));
    // O botão clicado some (ou passa a ser o da condição seguinte): o foco vai ao "Remover" que ocupou o lugar, ou ao "Acrescentar".
    this.focusAfterRender(
      () =>
        this.rows()[Math.min(index, this.rows().length - 1)]?.querySelector<HTMLElement>(
          '.row__remove',
        ) ?? this.host.nativeElement.querySelector<HTMLElement>('.add-condition'),
    );
  }

  protected setKind(index: number, kind: string): void {
    const campaign = this.store.campaign();
    if (campaign !== null) {
      const next = defaultCondition(
        kind as ConditionKind,
        campaign,
        this.skillIds(),
        this.ownBeatId(),
        this.resourceIds(),
      );
      const resource = this.resourceOf(next);
      const bounded = resource === null ? next : this.withinBounds(resource);
      this.conditions.update((list) => list.map((c, i) => (i === index ? bounded : c)));
    }
  }

  protected setTarget(index: number, target: string): void {
    this.updateEditable(index, (c) => {
      const next = withTarget(c, target);
      const resource = this.resourceOf(next);
      return resource === null ? next : this.withinBounds(resource);
    });
  }

  protected setHolder(index: number, who: string): void {
    const campaign = this.store.campaign();
    if (campaign !== null) {
      this.updateResource(index, (c) => withHolder(c, who as ResourceHolder, campaign));
    }
  }

  protected setNpc(index: number, npcId: string): void {
    this.updateResource(index, (c) => ({ ...c, npc_id: npcId }));
  }

  protected setValue(index: number, value: number): void {
    this.updateResource(index, (c) => withValue(c, value));
  }

  /** A condição como linha que se monta, ou `null` se é uma combinada (só se mostra). */
  protected editable(condition: Condition): EditableCondition | null {
    return isEditable(condition) ? condition : null;
  }

  /** A frase de uma condição combinada (`''` para as que se montam numa linha). */
  protected combinedText(condition: Condition): string {
    return isEditable(condition) ? '' : describeCombined(condition, (inner) => this.named(inner));
  }

  /** A condição de recurso, ou `null` se é de outro tipo. */
  protected resourceOf(condition: EditableCondition): ResourceCondition | null {
    return condition.kind === 'resource_at_least' || condition.kind === 'resource_at_most'
      ? condition
      : null;
  }

  /** O rótulo do número de uma condição de recurso: o comparador, para a linha se ler inteira. */
  protected valueLabel(condition: ResourceCondition): string {
    return condition.kind === 'resource_at_least' ? 'Pelo menos' : 'No máximo';
  }

  /** Os limites do recurso escolhido, para o campo do valor (sem recurso, uma faixa larga). */
  protected boundsOf(condition: ResourceCondition): { min: number; max: number } {
    const resource = this.publicResources().find((r) => r.id === condition.resource);
    return resource ? { min: resource.min, max: resource.max } : { min: -999, max: 999 };
  }

  /** O rótulo do campo que escolhe o que a condição cita. */
  protected targetLabel(kind: ConditionKind): string {
    return {
      at_location: 'Local',
      npc_down: 'NPC',
      beat_done: 'Marco',
      check_passed: 'Habilidade',
      turn_at_least: 'Turno',
      resource_at_least: 'Recurso',
      resource_at_most: 'Recurso',
    }[kind];
  }

  /** O que se pode escolher para o tipo. */
  protected optionsFor(kind: ConditionKind): SelectOption[] {
    return {
      at_location: this.locations(),
      npc_down: this.npcs(),
      beat_done: this.beats(),
      check_passed: this.skills(),
      turn_at_least: [],
      resource_at_least: this.resources(),
      resource_at_most: this.resources(),
    }[kind];
  }

  protected turnOf(condition: Condition): number {
    return condition.kind === 'turn_at_least' ? condition.turn : 0;
  }

  protected name(condition: Condition, index: number): string {
    const kind = isEditable(condition)
      ? (CONDITION_KINDS.find((k) => k.kind === condition.kind)?.label ?? condition.kind)
      : describeCombined(condition, (inner) => this.named(inner));
    return `condição ${index + 1} (${kind})`;
  }

  /** O que dizer quando não há o que escolher para o tipo (ou `''` se há). */
  protected emptyText(kind: ConditionKind): string {
    const none: Record<ConditionKind, [number, string]> = {
      at_location: [this.locations().length, 'Ainda não há locais. Crie um em Locais.'],
      npc_down: [this.npcs().length, 'Ainda não há NPCs. Crie um em NPCs.'],
      beat_done: [this.beats().length, 'Não há outro marco para citar. Crie um em Marcos.'],
      turn_at_least: [1, ''],
      check_passed: [
        this.skills().length,
        this.store.rules() === null
          ? 'O sistema de regras não carregou: confira em Visão geral.'
          : 'Este sistema de regras não tem habilidades.',
      ],
      resource_at_least: [this.resources().length, RESOURCE_EMPTY],
      resource_at_most: [this.resources().length, RESOURCE_EMPTY],
    };
    const [count, text] = none[kind];
    return count === 0 ? text : '';
  }

  /** O nome de um botão da lista, com a lista e de quem ela é (os mesmos botões se repetem pela página). */
  protected where(): string {
    return `${this.label().toLowerCase()}${this.owner() ? ` (${this.owner()})` : ''}`;
  }

  /** Uma condição de dentro de uma combinada, em palavras: o tipo e o nome do que ela cita. */
  private named(condition: Condition): string {
    if (!isEditable(condition)) {
      return describeCombined(condition, (inner) => (isEditable(inner) ? this.named(inner) : '…'));
    }
    const label = (
      CONDITION_KINDS.find((k) => k.kind === condition.kind)?.label ?? ''
    ).toLowerCase();
    if (condition.kind === 'turn_at_least') {
      return `${label} ${condition.turn}`;
    }
    const resource = this.resourceOf(condition);
    if (resource !== null) {
      const name =
        this.allResources().find((r) => r.id === resource.resource)?.name ?? resource.resource;
      return `${label} ${resource.value} de ${name}`;
    }
    const target = conditionTarget(condition) ?? '';
    const option = this.optionsFor(condition.kind).find((o) => o.value === target);
    return `${label} ${option?.label ?? target}`;
  }

  /** O mesmo limite preso à faixa do recurso escolhido (trocar de recurso não deixa um valor que nunca vale). */
  private withinBounds(condition: ResourceCondition): ResourceCondition {
    const { min, max } = this.boundsOf(condition);
    return withValue(condition, Math.min(max, Math.max(min, condition.value)));
  }

  private updateEditable(index: number, change: (c: EditableCondition) => EditableCondition): void {
    this.conditions.update((list) =>
      list.map((c, i) => (i === index && isEditable(c) ? change(c) : c)),
    );
  }

  private updateResource(index: number, change: (c: ResourceCondition) => ResourceCondition): void {
    this.updateEditable(index, (c) => {
      const resource = this.resourceOf(c);
      return resource === null ? c : change(resource);
    });
  }

  private rows(): HTMLElement[] {
    return Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('.row'));
  }

  private focusAfterRender(target: () => HTMLElement | null | undefined): void {
    afterNextRender(
      () => {
        const el = target();
        if (el && isFocusFree()) {
          focusElement(el);
        }
      },
      { injector: this.injector },
    );
  }

  private resourceIds(): string[] {
    return this.publicResources().map((r) => r.id);
  }

  private skillIds(): string[] {
    return (this.store.rules()?.skills ?? []).map((s) => s.id);
  }
}
