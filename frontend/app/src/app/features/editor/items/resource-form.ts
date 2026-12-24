import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { Resource } from '@contract/api_responses';
import { replaceAt } from '@shared/game/campaign-edit';
import { resourceUsage, type Usage } from '@shared/game/references';
import { VISIBILITY, boundProblem, type Bound } from '@shared/game/resource-text';
import { DvChoice } from '@shared/ui/choice/choice';
import { DvField } from '@shared/ui/field/field';
import { fieldValue, integerOf } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvNotice } from '@shared/ui/notice/notice';
import { ItemProblems } from '../components/item-problems';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { IdField } from '../components/id-field';
import { NameField } from '../components/name-field';
import { EditorStore } from '../editor.store';

const WHERE: Record<Usage['where'], string> = {
  regra: 'regra',
  acao: 'ação',
  marco: 'marco',
  fato: 'fato',
  npc: 'NPC',
};

/**
 * Um recurso da campanha: um número que cada personagem e NPC carrega (estresse, fé), com mínimo, máximo, valor inicial e
 * quem vê o valor. Esconder um que outra coisa lê avisa o que vai dar erro. O que ele faz na campanha fica ao lado, em
 * `dv-resource-use`.
 */
@Component({
  selector: 'dv-resource-form',
  imports: [DvDisclosure, DvChoice, DvField, DvInput, DvNotice, ItemProblems, NameField, IdField],
  templateUrl: './resource-form.html',
  styleUrl: './resource-form.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'dv-stack' },
})
export class ResourceForm {
  /** A posição na lista da campanha. */
  readonly position = input.required<number>();

  protected readonly store = inject(EditorStore);
  protected readonly item = computed(() => this.store.campaign()?.resources[this.position()]);
  protected readonly visibility = VISIBILITY;
  protected readonly fieldValue = fieldValue;
  protected readonly bounds: readonly { field: Bound; label: string }[] = [
    { field: 'min', label: 'Mínimo' },
    { field: 'max', label: 'Máximo' },
    { field: 'default', label: 'Começa em' },
  ];

  /**
   * Quem deixaria de funcionar com o recurso escondido: só quem expõe o valor (gatilho, condição, fórmula). O alvo de um
   * efeito e o valor inicial de NPC continuam valendo escondidos.
   */
  protected readonly brokenIfHidden = computed(() => {
    const campaign = this.store.campaign();
    const resource = this.item();
    if (campaign === null || resource === undefined || resource.visible_to === 'all') {
      return '';
    }
    const users = resourceUsage(campaign, resource.id).filter((u) => u.exposes);
    const names = users.map((u) => `${WHERE[u.where]} ${u.name}`).join(', ');
    return users.length === 0
      ? ''
      : `Usam ${resource.name || resource.id}: ${names}. Com o valor escondido eles dão erro, porque o que fazem contaria o valor a todos. Mude-os (abrem-se em “Depende dele”) ou deixe todos verem.`;
  });

  /** O erro de um número: o da tela, que vem na hora, ou o do servidor naquele campo. */
  protected boundError(resource: Resource, bound: Bound): string {
    return (
      boundProblem(resource, bound) || this.store.errorAt(`resources.${this.position()}.${bound}`)
    );
  }

  protected setName(resource: Resource, name: string): void {
    const position = this.position();
    this.store.rename('resource', resource.id, name, (c) => ({
      ...c,
      resources: replaceAt(c.resources, position, { ...resource, name }),
    }));
  }

  protected patch(resource: Resource, patch: Partial<Resource>): void {
    this.store.replaceIn('resources', this.position(), { ...resource, ...patch });
  }

  /** As frases do servidor sobre esconder um recurso usado: o aviso da tela já as diz em palavras. */
  protected readonly hiddenUse = (text: string): boolean => text.includes('nem todos veem');

  /** Um número digitado; vazio ou não inteiro não muda nada (o campo volta ao valor ao sair). */
  protected setBound(resource: Resource, field: Bound, event: Event): void {
    const value = integerOf(event);
    if (typeof value === 'number') {
      this.patch(resource, { [field]: value });
    }
  }

  /** Ao sair do campo, ele mostra o valor guardado (o que foi digitado e não valia não fica na tela). */
  protected restore(event: Event, value: number): void {
    (event.target as HTMLInputElement).value = String(value);
  }

  protected setVisibility(resource: Resource, value: string): void {
    const found = VISIBILITY.find((v) => v.value === value);
    if (found !== undefined) {
      this.patch(resource, { visible_to: found.value });
    }
  }
}
