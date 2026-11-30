import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Resource } from '@contract/api_responses';
import { replaceAt } from '@shared/game/campaign-edit';
import { resourceUsage, type Usage } from '@shared/game/references';
import {
  VISIBILITY,
  boundProblem,
  describeResource,
  hasBoundProblem,
  rangeLabel,
  type Bound,
} from '@shared/game/resource-text';
import { DvChoice } from '@shared/ui/choice/choice';
import { DvField } from '@shared/ui/field/field';
import { fieldValue, integerOf } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvListEditor } from '@shared/ui/list-editor/list-editor';
import { DvNotice } from '@shared/ui/notice/notice';
import { ItemProblems } from '../components/item-problems';
import { NameIdFields } from '../components/name-id-fields';
import { EditorStore } from '../editor.store';

const WHERE: Record<Usage['where'], string> = {
  regra: 'Regra',
  marco: 'Marco',
  fato: 'Fato',
  npc: 'Valor inicial de',
};

/**
 * Os recursos da campanha: números que cada personagem e NPC carrega (estresse, fé), com mínimo, máximo, valor inicial
 * e quem vê o valor. Mostra também os do sistema, só para ler, e onde cada recurso é usado.
 */
@Component({
  selector: 'dv-resources-section',
  imports: [
    DvChoice,
    DvField,
    DvInput,
    DvListEditor,
    DvNotice,
    ItemProblems,
    NameIdFields,
    RouterLink,
  ],
  templateUrl: './resources-section.html',
  styleUrl: './resources-section.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ResourcesSection {
  protected readonly store = inject(EditorStore);
  protected readonly visibility = VISIBILITY;
  protected readonly describe = describeResource;
  protected readonly fieldValue = fieldValue;
  protected readonly hasBoundProblem = hasBoundProblem;
  protected readonly bounds: readonly { field: Bound; label: string }[] = [
    { field: 'min', label: 'Mínimo' },
    { field: 'max', label: 'Máximo' },
    { field: 'default', label: 'Começa em' },
  ];
  protected readonly nameOf = (resource: Resource): string => resource.name || resource.id;

  /** Os recursos do sistema escolhido, numa frase (`null` enquanto o sistema não chegou). */
  protected readonly fromSystem = computed(() => {
    const rules = this.store.rules();
    if (rules === null) {
      return null;
    }
    if (rules.resources.length === 0) {
      return `O sistema ${rules.name} não tem recursos: os daqui valem só nesta campanha.`;
    }
    const list = rules.resources.map(rangeLabel).join(', ');
    return `Do sistema ${rules.name}, valendo em toda campanha dele: ${list}. Para mudá-los, edite o sistema de regras.`;
  });

  /** Onde cada recurso é usado, pelo id. */
  private readonly usages = computed(() => {
    const campaign = this.store.campaign();
    if (campaign === null) {
      return new Map<string, Usage[]>();
    }
    return new Map(campaign.resources.map((r) => [r.id, resourceUsage(campaign, r.id)]));
  });

  /** Onde o recurso é usado, em palavras; a regra leva até a tela dela. */
  protected usageOf(resource: Resource): { label: string; rule: number | null }[] {
    return (this.usages().get(resource.id) ?? []).map((u) => ({
      label: `${WHERE[u.where]} ${u.name}`,
      rule: u.where === 'regra' ? u.index : null,
    }));
  }

  /**
   * Quem deixaria de funcionar se o recurso ficasse escondido: só quem expõe o valor (gatilho, condição, fórmula). O
   * alvo de um efeito e o valor inicial de NPC continuam valendo escondidos.
   */
  protected brokenIfHidden(resource: Resource): string {
    if (resource.visible_to === 'all') {
      return '';
    }
    const users = (this.usages().get(resource.id) ?? []).filter((u) => u.exposes);
    if (users.length === 0) {
      return '';
    }
    const names = users.map((u) => `${WHERE[u.where].toLowerCase()} ${u.name}`).join(', ');
    return `Usam ${resource.name || resource.id}: ${names}. Com o valor escondido eles dão erro, porque o que fazem contaria o valor a todos. Mude-os (as regras se abrem pelo "Usado em") ou deixe todos verem.`;
  }

  /** O erro de um número: o da tela, que vem na hora, ou o do servidor naquele campo. */
  protected boundError(index: number, resource: Resource, bound: Bound): string {
    return boundProblem(resource, bound) || this.store.errorAt(`resources.${index}.${bound}`);
  }

  protected setName(index: number, resource: Resource, name: string): void {
    this.store.rename('resource', resource.id, name, (c) => ({
      ...c,
      resources: replaceAt(c.resources, index, { ...resource, name }),
    }));
  }

  protected patch(index: number, resource: Resource, patch: Partial<Resource>): void {
    this.store.replaceIn('resources', index, { ...resource, ...patch });
  }

  /** As frases do servidor sobre esconder um recurso usado: o aviso da tela já as diz em palavras. */
  protected readonly hiddenUse = (text: string): boolean => text.includes('nem todos veem');

  /** Um número digitado; vazio ou não inteiro não muda nada (o campo volta ao valor ao sair). */
  protected setBound(index: number, resource: Resource, field: Bound, event: Event): void {
    const value = integerOf(event);
    if (typeof value === 'number') {
      this.patch(index, resource, { [field]: value });
    }
  }

  /** Ao sair do campo, ele mostra o valor guardado (o que foi digitado e não valia não fica na tela). */
  protected restore(event: Event, value: number): void {
    (event.target as HTMLInputElement).value = String(value);
  }

  protected setVisibility(index: number, resource: Resource, value: string): void {
    const found = VISIBILITY.find((v) => v.value === value);
    if (found !== undefined) {
      this.patch(index, resource, { visible_to: found.value });
    }
  }

  protected remove(index: number): void {
    const campaign = this.store.campaign();
    const resource = campaign?.resources[index];
    if (!campaign || resource === undefined) {
      return;
    }
    const usage = resourceUsage(campaign, resource.id);
    const parts = [`Recurso "${resource.name || resource.id}" removido.`];
    if (usage.some((u) => u.where === 'npc')) {
      parts.push('Os valores iniciais dos NPCs saem junto.');
    }
    if (usage.some((u) => u.where !== 'npc')) {
      parts.push('As regras e condições que o usam ficam com erro até você mudá-las.');
    }
    this.store.remove('resource', resource.id, parts.join(' '));
  }
}
