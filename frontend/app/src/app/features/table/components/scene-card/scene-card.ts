import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DvKeyValue, type KeyValueItem } from '@shared/ui/key-value/key-value';
import type { Scene } from '@shared/game/scene';

const names = (list: readonly { name: string }[], none: string): string =>
  list.length > 0 ? list.map((item) => item.name).join(', ') : none;

/**
 * O cartão da cena atual: local, descrição e quem está aqui. As saídas não ficam no cartão (decisão de 2026-12-06): quem
 * quer mudar de lugar usa o botão Ir da barra de ações, que lista os destinos; o cartão fica leve.
 */
@Component({
  selector: 'dv-scene-card',
  imports: [DvKeyValue],
  templateUrl: './scene-card.html',
  styleUrl: './scene-card.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SceneCard {
  readonly scene = input.required<Scene>();
  /** Quem está na cena; sem ninguém, a linha nem aparece (em vez de "ninguém" solto). */
  protected readonly facts = computed<KeyValueItem[]>(() =>
    this.scene().npcs.length === 0
      ? []
      : [{ label: 'Presentes', value: names(this.scene().npcs, '') }],
  );
}
