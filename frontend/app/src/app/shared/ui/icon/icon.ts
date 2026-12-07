import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { PIXELS, pixelPath } from './icon-pixels';

/** O conjunto fechado de ícones: as ações do jogo, os tons de status e fechar. */
export type IconName =
  | 'go'
  | 'check'
  | 'attack'
  | 'sheet'
  | 'say'
  | 'talk'
  | 'command'
  | 'ok'
  | 'warn'
  | 'info'
  | 'danger'
  | 'close'
  | 'add'
  | 'book'
  | 'table'
  | 'map'
  | 'person'
  | 'flag'
  | 'scroll'
  | 'eye'
  | 'menu'
  | 'back'
  | 'mail'
  | 'panel'
  | 'save'
  | 'copy'
  | 'retry'
  | 'undo'
  | 'trash'
  | 'up'
  | 'down'
  | 'play';

/**
 * Ícone decorativo: sempre escondido do leitor de tela, então vem junto de um texto (ou o controle que o contém tem
 * nome acessível). Herda a cor do texto. O desenho é uma grade de 8 por 8 pixels (`icon-pixels.ts`), ampliada 2x (pequeno) ou 3x (médio).
 */
@Component({
  selector: 'dv-icon',
  templateUrl: './icon.html',
  styleUrl: './icon.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[class]': "'icon icon--' + size()" },
})
export class DvIcon {
  readonly name = input.required<IconName>();
  readonly size = input<'sm' | 'md'>('md');
  protected readonly path = computed(() => pixelPath(PIXELS[this.name()]));
}
