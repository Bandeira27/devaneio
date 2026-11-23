import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { Character, ResourceInfo, RulesView } from '@contract/api_responses';
import { DvKeyValue, type KeyValueItem } from '@shared/ui/key-value/key-value';
import { DvPips } from '@shared/ui/pips/pips';

/**
 * A marca, em texto, do recurso que não é de todos. Diz o que importa a quem lê (os outros jogadores não veem) e vale
 * igual para o jogador e para o anfitrião que joga com um personagem.
 */
const SECRET_MARK: Record<ResourceInfo['visible_to'], string> = {
  all: '',
  owner: ' (o grupo não vê)',
  host: ' (o grupo não vê)',
};

/**
 * A ficha do personagem: pontos de vida, recursos, atributos e inventário (os itens que são armas aparecem pelo nome
 * da arma). Recursos vêm logo depois dos pontos de vida, porque mudam a cada cena como eles; aparecem pelo nome, com
 * o valor e o máximo ("3 de 10"), e só os que vieram no personagem: o servidor já tirou os que quem olha não pode ver.
 * O que não é de todos leva a marca em texto ("o grupo não vê"), para não ser lido em voz alta à mesa.
 * Serve à folha "Ficha" e ao painel fixo da mesa larga. Só mostra: não tem estado, teclado nem movimento próprio (os
 * pontos de vida animam em `dv-pips`).
 */
@Component({
  selector: 'dv-character-card',
  imports: [DvKeyValue, DvPips],
  templateUrl: './character-card.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CharacterCard {
  readonly character = input.required<Character>();
  readonly rules = input.required<RulesView>();

  protected readonly items = computed<KeyValueItem[]>(() => {
    const character = this.character();
    const rules = this.rules();
    const weapon = (id: string): string => rules.weapons.find((w) => w.id === id)?.name ?? id;
    return [
      ...rules.resources
        .filter((r) => r.id in character.resources)
        .map((r) => ({
          label: r.name,
          value: `${character.resources[r.id]} de ${r.max}${SECRET_MARK[r.visible_to]}`,
        })),
      ...rules.attributes.map((a) => ({
        label: a.name,
        value: String(character.attributes[a.id] ?? '—'),
      })),
      {
        label: 'Inventário',
        value:
          character.inventory.length > 0 ? character.inventory.map(weapon).join(', ') : 'vazio',
      },
    ];
  });
}
