import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import type { Npc } from '@contract/api_responses';
import { replaceAt } from '@shared/game/campaign-edit';
import { outside, rangeLabel } from '@shared/game/resource-text';
import { DvButton } from '@shared/ui/button/button';
import { DvChoice, type ChoiceOption } from '@shared/ui/choice/choice';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvField } from '@shared/ui/field/field';
import { fieldValue, integerOf } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvSelect, type SelectOption } from '@shared/ui/select/select';
import { DvStepper } from '@shared/ui/stepper/stepper';
import { ItemPick } from '../components/item-pick/item-pick';
import { ItemProblems } from '../components/item-problems';
import { NpcAttributes } from '../components/npc-attributes';
import { LinesField } from '../components/lines-field';
import { IdField } from '../components/id-field';
import { NameField } from '../components/name-field';
import { NpcTalkEditor } from '../components/npc-talk';
import { EditorStore } from '../editor.store';

/** Um recurso que um NPC pode carregar, com o valor inicial padrão quando a campanha o conhece. */
interface StartingResource {
  id: string;
  label: string;
  min: number;
  max: number;
  /** "Vazio: começa em 0." (o recurso do sistema não traz o padrão para a tela: "começa no padrão"). */
  hint: string;
}

/**
 * Um NPC: quem é, onde começa, de que facção, como trata o grupo (disposição), a arma, o valor inicial dos
 * recursos, a cena de morte, a conversa e as notas privadas.
 */
@Component({
  selector: 'dv-npc-form',
  imports: [
    DvDisclosure,
    DvIcon,
    ItemPick,
    DvButton,
    DvChoice,
    DvField,
    DvInput,
    DvSelect,
    DvStepper,
    ItemProblems,
    LinesField,
    NameField,
    IdField,
    NpcAttributes,
    NpcTalkEditor,
  ],
  templateUrl: './npc-form.html',
  styleUrl: './npc-form.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'dv-stack' },
})
export class NpcForm {
  /** A posição na lista da campanha. */
  readonly position = input.required<number>();

  protected readonly store = inject(EditorStore);
  protected readonly fieldValue = fieldValue;
  /** O "Avançado" abre sozinho quando há erro dentro, e não fecha sozinho depois. */
  protected readonly advancedOpen = signal(false);
  private readonly advancedError = computed(() => {
    const npc = this.item();
    return (
      npc !== undefined &&
      (this.orphans(npc).length > 0 ||
        this.resources().some((res) => this.startError(npc, res) !== '') ||
        ['weapon_id', 'attributes', 'resources', 'disposition'].some(
          (field) => this.store.errorAt(`npcs.${this.position()}.${field}`) !== '',
        ))
    );
  });

  constructor() {
    effect(() => {
      if (this.advancedError()) {
        this.advancedOpen.set(true);
      }
    });
  }

  protected readonly deathOptions: readonly ChoiceOption[] = [
    { value: 'plain', label: 'Só o texto', detail: 'Cai e morre no feed, sem cena.' },
    {
      value: 'skull',
      label: 'Com caveira',
      detail: 'A mesa vê uma caveira cair quando ele morre.',
    },
  ];
  protected readonly weapons = computed<SelectOption[]>(() => [
    { value: '', label: '(a arma padrão do sistema)' },
    ...(this.store.rules()?.weapons ?? []).map((w) => ({ value: w.id, label: w.name })),
  ]);
  protected readonly item = computed(() => this.store.campaign()?.npcs[this.position()]);

  /** Os recursos que valem nesta campanha, do sistema e dela, na ordem em que a ficha os mostra. */
  protected readonly resources = computed<StartingResource[]>(() => [
    ...(this.store.rules()?.resources ?? []).map((r) => ({
      id: r.id,
      label: rangeLabel(r),
      min: r.min,
      max: r.max,
      hint: 'Vazio: começa no padrão do sistema.',
    })),
    ...(this.store.campaign()?.resources ?? []).map((r) => ({
      id: r.id,
      label: rangeLabel(r),
      min: r.min,
      max: r.max,
      hint: `Vazio: começa em ${r.default}.`,
    })),
  ]);

  /**
   * Valores iniciais de recursos que não existem mais (o autor trocou de sistema ou removeu o recurso): a tela os
   * mostra para o autor poder tirá-los, senão a campanha não grava e nenhum campo os alcança.
   */
  protected orphans(npc: Npc): string[] {
    const known = new Set(this.resources().map((r) => r.id));
    return Object.keys(npc.resources).filter((id) => !known.has(id));
  }

  /** O valor inicial fora dos limites do recurso, na hora (o servidor confere o mesmo). */
  protected startError(npc: Npc, res: StartingResource): string {
    const value = npc.resources[res.id];
    return value !== undefined && (value < res.min || value > res.max)
      ? outside(res.min, res.max)
      : '';
  }

  /** Tira o valor inicial de um recurso (o que não existe mais, ou para voltar ao padrão). */
  protected dropStart(index: number, npc: Npc, resourceId: string): void {
    this.patch(index, npc, {
      resources: Object.fromEntries(
        Object.entries(npc.resources).filter(([id]) => id !== resourceId),
      ),
    });
  }

  /** Ao sair do campo, ele mostra o valor guardado (o que não era inteiro não fica na tela). */
  protected restoreStart(event: Event, npc: Npc, resourceId: string): void {
    (event.target as HTMLInputElement).value = String(npc.resources[resourceId] ?? '');
  }

  /** O valor inicial de um recurso: vazio volta ao padrão; o que ainda não é inteiro não muda nada. */
  protected setStart(index: number, npc: Npc, resourceId: string, event: Event): void {
    const value = integerOf(event);
    if (value === 'empty') {
      this.dropStart(index, npc, resourceId);
    } else if (value !== null) {
      this.patch(index, npc, { resources: { ...npc.resources, [resourceId]: value } });
    }
  }

  protected setName(index: number, npc: Npc, name: string): void {
    this.store.rename('npc', npc.id, name, (c) => ({
      ...c,
      npcs: replaceAt(c.npcs, index, { ...npc, name }),
    }));
  }

  protected patch(index: number, npc: Npc, patch: Partial<Npc>): void {
    this.store.replaceIn('npcs', index, { ...npc, ...patch });
  }
}
