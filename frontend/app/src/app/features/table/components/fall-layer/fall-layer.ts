import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  output,
} from '@angular/core';
import type { FallScene } from '@shared/game/feed';
import { DvFallScene } from '@shared/ui/fall-scene/fall-scene';
import { DvSceneVeil } from '@shared/ui/scene-veil/scene-veil';
import { FALL_SHOW_MS, REVEAL_CLOCK } from '../../table.reveal';

/**
 * A cena de quem caiu ou morreu (`dv-fall-scene`) no palco das cenas da mesa (`dv-scene-veil`): a mesa escurece e a vela ou a
 * caveira fica no centro da janela, como o dado. É decoração, porque o feed e a faixa do grupo já dizem o que aconteceu. Um
 * toque em qualquer ponto ou Esc a dispensa; sem isso ela sai sozinha em `FALL_SHOW_MS`, contados de novo se alguém mais cai
 * com ela à vista. `closed` avisa, uma vez por cena, com a chave dela.
 */
@Component({
  selector: 'dv-fall-layer',
  imports: [DvFallScene, DvSceneVeil],
  templateUrl: './fall-layer.html',
  styleUrl: './fall-layer.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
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

  constructor() {
    effect(() => {
      const scene = this.scene();
      this.cancel?.();
      this.cancel = undefined;
      if (scene !== null) {
        this.cancel = this.clock.setTimer(() => this.closed.emit(scene.key), FALL_SHOW_MS);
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
