import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  inject,
  output,
} from '@angular/core';

/**
 * Põe na camada de cima da janela um elemento com `popover="manual"`, sem tirar o foco de quem está digitando. Sem suporte a
 * popover (navegador antigo, jsdom) ele fica escondido pelo CSS: o que a cena conta já está escrito no feed.
 */
export function showOnTop(element: HTMLElement): void {
  if (typeof element.showPopover === 'function') {
    element.showPopover();
  }
}

/**
 * O palco de uma cena da mesa: a janela inteira escurece e o que está dentro fica no centro, acima de tudo. É decoração
 * (`aria-hidden`), mas o toque no fundo não chega à página enquanto está à vista; um toque em qualquer ponto ou Esc pede para
 * sair (`dismissed`). Quem o usa decide quando ele aparece e sai, e o tira do template com `animate.leave="dv-leave"`. A cena
 * do dado (`dv-dice-overlay`) usa o mesmo estilo, com o próprio tempo.
 */
@Component({
  selector: 'dv-scene-veil',
  templateUrl: './scene-veil.html',
  styleUrl: './scene-veil.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    popover: 'manual',
    'aria-hidden': 'true',
    class: 'dv-enter',
    '(click)': 'dismissed.emit()',
    '(document:keydown.escape)': 'dismissed.emit()',
  },
})
export class DvSceneVeil {
  readonly dismissed = output();

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    afterNextRender(() => showOnTop(element));
  }
}
