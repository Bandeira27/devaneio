import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Resource } from '@contract/api_responses';
import { changesResource, resourceUsage, type ItemKind, type Usage } from '@shared/game/references';
import { describeResource, hasBoundProblem, outside } from '@shared/game/resource-text';
import { DvButton } from '@shared/ui/button/button';
import { DvField } from '@shared/ui/field/field';
import { integerOf } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvSelect } from '@shared/ui/select/select';
import { EditorDesk } from '../../editor-desk';
import { sectionOfKind } from '../../editor-sections';
import { EditorStore } from '../../editor.store';

/** O tipo de item de cada lugar que cita um recurso. */
const KIND_OF: Record<Usage['where'], ItemKind> = {
  regra: 'rule',
  acao: 'action',
  marco: 'beat',
  fato: 'fact',
  npc: 'npc',
};

/**
 * O que um recurso faz na campanha, ao lado da ficha dele: como fica, quem o muda, quem depende dele (o que lê o valor) e
 * os NPCs que começam com outro número, que se acertam aqui mesmo. De um recurso que todos veem se cria uma regra que
 * reage a ele. Só leitura: os links continuam levando.
 */
@Component({
  selector: 'dv-resource-use',
  imports: [DvButton, DvField, DvIcon, DvInput, DvSelect, RouterLink],
  templateUrl: './resource-use.html',
  styleUrl: './resource-use.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ResourceUse {
  readonly resource = input.required<Resource>();

  protected readonly desk = inject(EditorDesk);
  protected readonly store = inject(EditorStore);
  protected readonly describe = describeResource;
  protected readonly broken = hasBoundProblem;

  /** Onde o valor inicial cai entre o mínimo e o máximo, em porcentagem. */
  protected readonly start = computed(() => {
    const { min, max, default: at } = this.resource();
    return ((at - min) / Math.max(1, max - min)) * 100;
  });

  private readonly uses = computed(() => {
    const campaign = this.store.campaign();
    const { id } = this.resource();
    return campaign === null
      ? []
      : resourceUsage(campaign, id).map((use) => ({
          ...use,
          changes: changesResource(campaign, use, id),
          kind: KIND_OF[use.where],
          icon: sectionOfKind(KIND_OF[use.where]).icon,
        }));
  });
  /** Quem muda o valor e quem o lê; uma regra pode estar nos dois. */
  protected readonly groups = computed(() => [
    {
      title: 'Quem o muda',
      none: 'Nada ainda: ele nunca sai do valor inicial.',
      items: this.uses().filter((use) => use.changes),
    },
    {
      title: 'Depende dele',
      none: 'Nada ainda: ele muda, mas nada acontece.',
      items: this.uses().filter((use) => use.exposes),
    },
  ]);

  private readonly npcs = computed(() =>
    (this.store.campaign()?.npcs ?? []).map((npc, position) => ({
      position,
      name: npc.name || npc.id,
      value: npc.resources[this.resource().id],
    })),
  );
  protected readonly special = computed(() => this.npcs().filter((n) => n.value !== undefined));
  protected readonly usual = computed(() => [
    { value: '', label: '(escolha)' },
    ...this.npcs()
      .filter((n) => n.value === undefined)
      .map((n) => ({ value: String(n.position), label: n.name })),
  ]);

  protected problem(value: number | undefined): string {
    const { min, max } = this.resource();
    return value !== undefined && (value < min || value > max) ? outside(min, max) : '';
  }

  /** Um número digitado; vazio ou não inteiro não muda nada (o campo volta ao valor ao sair). */
  protected type(position: number, event: Event): void {
    const value = integerOf(event);
    if (typeof value === 'number') {
      this.setStart(position, value);
    }
  }

  protected restore(event: Event, value: number | undefined): void {
    (event.target as HTMLInputElement).value = String(value);
  }

  /** O valor com que um NPC começa; `null` volta ao padrão do recurso. */
  protected setStart(position: number, value: number | null): void {
    const npc = this.store.campaign()?.npcs[position];
    if (npc !== undefined) {
      const { id } = this.resource();
      const rest = Object.fromEntries(Object.entries(npc.resources).filter(([key]) => key !== id));
      this.store.replaceIn('npcs', position, {
        ...npc,
        resources: value === null ? rest : { ...rest, [id]: value },
      });
    }
  }
}
