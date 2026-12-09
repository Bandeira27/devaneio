import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { DvDiceScene } from '../dice-scene/dice-scene';

/** Quanto a cena fica à vista: a rolagem (900 ms) e uma pausa para ver o resultado pousado. */
export const DICE_SHOW_MS = 2000;
/** O tempo da saída (`dv-leave`, `--dv-duration-fast`) antes de avisar que fechou. */
export const DICE_LEAVE_MS = 250;

/**
 * A rolagem como um momento de suspense: a mesa escurece, e a cena do dado (`dv-dice-scene`, um d20 ou dois d6) fica no
 * centro da janela, como a chave de troca de tela, em vez de morar no texto da campanha. O resultado continua por
 * escrito no feed. É decoração: `aria-hidden`, no topo da página (`popover="manual"`, sem tirar o foco de quem está
 * digitando), e não é obrigatória: um toque em qualquer ponto ou Esc a dispensa, e ela some sozinha em `DICE_SHOW_MS`.
 * Enquanto está à vista, o toque no fundo não chega à página. Quem decide quando mostrá-la, e se há movimento a mostrar,
 * é quem a usa; `closed` avisa uma vez, quando saiu.
 */
@Component({
  selector: 'dv-dice-overlay',
  imports: [DvDiceScene],
  templateUrl: './dice-overlay.html',
  styleUrl: './dice-overlay.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    popover: 'manual',
    'aria-hidden': 'true',
    '[class.dv-enter]': '!leaving()',
    '[class.dv-leave]': 'leaving()',
    '(click)': 'dismiss()',
    '(document:keydown.escape)': 'dismiss()',
  },
})
export class DvDiceOverlay {
  /** A face do d20, de 1 a 20. */
  readonly face = input<number | null>(null);
  /** As faces dos dois d6 de um teste de 2d6, de 1 a 6. */
  readonly faces = input<readonly [number, number] | null>(null);
  /** A cena saiu da tela (some sozinha, ou foi dispensada). */
  readonly closed = output();

  protected readonly leaving = signal(false);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    afterNextRender(() => {
      const el = this.element.nativeElement;
      // Sem popover (navegador antigo, jsdom), a cena fica escondida pelo CSS: o resultado já está no texto.
      if (typeof el.showPopover === 'function') {
        el.showPopover();
      }
    });
    this.timer = setTimeout(() => this.dismiss(), DICE_SHOW_MS);
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  /** Começa a sair; chamado de novo (toque, Esc, tempo), não faz nada. */
  protected dismiss(): void {
    if (this.leaving()) {
      return;
    }
    clearTimeout(this.timer);
    this.leaving.set(true);
    this.timer = setTimeout(() => this.closed.emit(), DICE_LEAVE_MS);
  }
}
