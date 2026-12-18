import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
} from '@angular/core';
import type { FallScene } from '@shared/game/feed';
import { DvFallScene } from '@shared/ui/fall-scene/fall-scene';
import { REVEAL_CLOCK } from '../../table.reveal';

/** Quanto a camada fica à vista depois que a última vela pousa: três passos de leitura, como a saída do CSS. */
const SHOW_STEPS = 3;
/** A queda (1200 ms), o escalonamento e a saída da camada, com folga, antes de tirá-la da tela. */
const SETTLE_MS = 2000;

/**
 * A camada da cena de quem caiu (`dv-fall-scene`) por cima da coluna da história. É decoração: `aria-hidden`, sem véu e
 * sem pegar toque (`pointer-events: none`), porque o feed e a faixa do grupo já dizem o que aconteceu. Um toque em
 * qualquer ponto da página ou Esc a dispensa, e o toque segue para o que foi tocado; sem toque ela sai sozinha. `closed`
 * avisa, uma vez por cena, com a chave dela.
 */
@Component({
  selector: 'dv-fall-layer',
  imports: [DvFallScene],
  templateUrl: './fall-layer.html',
  styleUrl: './fall-layer.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:pointerdown)': 'dismiss()',
    '(document:keydown.escape)': 'dismiss()',
  },
})
export class FallLayer {
  readonly scene = input<FallScene | null>(null);
  readonly closed = output<string>();

  private readonly clock = inject(REVEAL_CLOCK);
  /** Com movimento reduzido a vela aparece já apagada, sem encenar. */
  protected animates(): boolean {
    return !this.clock.skipsWait();
  }
  private cancel: (() => void) | undefined;
  protected readonly visible = computed(() => {
    const scene = this.scene();
    return scene === null ? [] : [scene];
  });

  constructor() {
    effect(() => {
      const scene = this.scene();
      this.cancel?.();
      this.cancel = undefined;
      if (scene !== null) {
        this.cancel = this.clock.setTimer(
          () => this.closed.emit(scene.key),
          SHOW_STEPS * this.clock.stepMs() + SETTLE_MS,
        );
      }
    });
    inject(DestroyRef).onDestroy(() => this.cancel?.());
  }

  protected dismiss(): void {
    const scene = this.scene();
    if (scene !== null) {
      this.cancel?.();
      this.cancel = undefined;
      this.closed.emit(scene.key);
    }
  }
}
