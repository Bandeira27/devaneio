import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { Npc } from '@contract/api_responses';
import { replaceAt } from '@shared/game/campaign-edit';
import { outside, rangeLabel } from '@shared/game/resource-text';
import { DvButton } from '@shared/ui/button/button';
import { DvChoice, type ChoiceOption } from '@shared/ui/choice/choice';
import { DvField } from '@shared/ui/field/field';
import { fieldValue, integerOf } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvListEditor } from '@shared/ui/list-editor/list-editor';
import { DvSelect, type SelectOption } from '@shared/ui/select/select';
import { DvStepper } from '@shared/ui/stepper/stepper';
import { ItemProblems } from '../components/item-problems';
import { NpcAttributes } from '../components/npc-attributes';
import { LinesField } from '../components/lines-field';
import { NameIdFields } from '../components/name-id-fields';
import { NpcTalkEditor } from '../components/npc-talk';
import { EditorStore } from '../editor.store';

const NONE: SelectOption = { value: '', label: '(nenhum)' };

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
 * Os NPCs: quem são, onde começam, de que facção, como tratam o grupo (disposição), a arma, o valor inicial dos
 * recursos, a cena de morte, a conversa e as notas privadas.
 */
@Component({
  selector: 'dv-npcs-section',
  imports: [
    DvButton,
    DvChoice,
    DvField,
    DvInput,
    DvListEditor,
    DvSelect,
    DvStepper,
    ItemProblems,
    LinesField,
    NameIdFields,
    NpcAttributes,
    NpcTalkEditor,
  ],
  templateUrl: './npcs-section.html',
  styleUrl: './npcs-section.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NpcsSection {
  protected readonly store = inject(EditorStore);
  protected readonly fieldValue = fieldValue;
  protected readonly deathOptions: readonly ChoiceOption[] = [
    { value: 'plain', label: 'Só o texto', detail: 'Cai e morre no feed, sem cena.' },
    {
      value: 'skull',
      label: 'Com caveira',
      detail: 'A mesa vê uma caveira cair quando ele morre.',
    },
  ];
  protected readonly nameOf = (npc: Npc): string => npc.name || npc.id;
  protected readonly locations = computed<SelectOption[]>(() => [
    NONE,
    ...(this.store.campaign()?.locations ?? []).map((l) => ({
      value: l.id,
      label: l.name || l.id,
    })),
  ]);
  protected readonly factions = computed<SelectOption[]>(() => [
    NONE,
    ...(this.store.campaign()?.factions ?? []).map((f) => ({ value: f.id, label: f.name || f.id })),
  ]);
  protected readonly weapons = computed<SelectOption[]>(() => [
    { value: '', label: '(a arma padrão do sistema)' },
    ...(this.store.rules()?.weapons ?? []).map((w) => ({ value: w.id, label: w.name })),
  ]);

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

  protected remove(index: number): void {
    const npc = this.store.campaign()?.npcs[index];
    if (npc === undefined) {
      return;
    }
    this.store.remove(
      'npc',
      npc.id,
      `NPC "${npc.name || npc.id}" removido. Os fatos que falavam dele ficam sem assunto.`,
    );
  }
}
