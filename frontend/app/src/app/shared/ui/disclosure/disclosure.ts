import { ChangeDetectionStrategy, Component, effect, input, model, untracked } from '@angular/core';
import { DvIcon } from '../icon/icon';

/**
 * Uma parte que abre e fecha (accordion), sobre o `<details>` nativo: teclado e leitor de tela vêm do navegador. É uma caixa com
 * a barra do título, a seta que aponta para o que se abre e, em `detail`, o que há dentro, dito enquanto está fechada. A barra
 * inteira é o alvo; aberta, o conteúdo fica na mesma caixa, afastado da borda. Ao abrir, ele aparece com um fade (onde o
 * navegador suporta `::details-content`).
 *
 * `open` é de duas vias. `autoOpen` só abre: quando fica verdadeiro (há algo escrito, há um erro dentro), o detalhe se abre; quando
 * deixa de ser, continua como está, para não se fechar debaixo de quem está mexendo nele.
 */
@Component({
  selector: 'dv-disclosure',
  imports: [DvIcon],
  templateUrl: './disclosure.html',
  styleUrl: './disclosure.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DvDisclosure {
  readonly label = input.required<string>();
  /** O que há dentro ("identificador, para que serve"): some ao abrir. */
  readonly detail = input('');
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
