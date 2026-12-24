import {
  CdkConnectedOverlay,
  CdkOverlayOrigin,
  type ConnectedPosition,
} from '@angular/cdk/overlay';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { DvIcon } from '../icon/icon';

/**
 * Ajuda sob demanda: um "?" que abre um balão com a explicação projetada. É para o que ensina e não decide (rule 13): o que
 * a pessoa precisa saber para não errar continua à vista.
 *
 * - `about`: sobre o que é ("o roteiro"); o botão se chama "Ajuda sobre o roteiro".
 *
 * Teclado e leitor de tela: Enter ou Espaço abre, o foco entra no balão (um diálogo não modal com nome) e Esc o fecha e
 * devolve o foco ao botão. Clicar fora também fecha. Toque: o mesmo botão, com alvo de 44 px. Só a opacidade se anima.
 */
@Component({
  selector: 'dv-help',
  imports: [CdkConnectedOverlay, CdkOverlayOrigin, DvIcon],
  templateUrl: './help.html',
  styleUrl: './help.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DvHelp {
  readonly about = input.required<string>();

  protected readonly shown = signal(false);
  private readonly button = viewChild.required<ElementRef<HTMLElement>>('button');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  protected readonly positions: ConnectedPosition[] = [
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top' },
    { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom' },
  ];

  protected entered(): void {
    this.panel()?.nativeElement.focus({ preventScroll: true });
  }

  protected close(): void {
    this.shown.set(false);
  }

  /** O clique no próprio botão já alterna: aqui só o de fora dele. */
  protected outside(event: MouseEvent): void {
    if (!this.button().nativeElement.contains(event.target as Node)) {
      this.close();
    }
  }

  protected key(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.stopPropagation(); // fecha só o balão, e não a folha por baixo
      this.close();
      this.button().nativeElement.focus();
    }
  }
}
