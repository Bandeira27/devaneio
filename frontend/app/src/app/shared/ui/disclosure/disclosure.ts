import { ChangeDetectionStrategy, Component, effect, input, model, untracked } from '@angular/core';

/**
 * Detalhe que abre e fecha, sobre o `<details>` nativo (teclado e leitor de tela vêm do navegador). O resumo tem
 * alvo de toque de 44 px; ao abrir, o conteúdo aparece com um fade (onde o navegador suporta `::details-content`).
 * `open` é de duas vias. `autoOpen` só abre: quando fica verdadeiro (há algo escrito, há um erro dentro), o detalhe se abre; quando
 * deixa de ser, continua como está, para não se fechar debaixo de quem está mexendo nele.
 */
@Component({
  selector: 'dv-disclosure',
  templateUrl: './disclosure.html',
  styleUrl: './disclosure.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DvDisclosure {
  readonly label = input.required<string>();
  readonly open = model(false);
  readonly autoOpen = input(false);

  constructor() {
    effect(() => {
      if (this.autoOpen()) {
        untracked(() => this.open.set(true));
      }
    });
  }

  protected toggled(event: Event): void {
    this.open.set((event.target as HTMLDetailsElement).open);
  }
}
