import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Rodapé de uma folha: os botões de ação, com a regra de composição num só lugar (CSS em `styles/sheet.css`).
 * Os botões ficam **separados nas pontas** (`space-between`): a ação secundária (voltar, cancelar) vem antes, à esquerda, e a
 * primária por último, à direita, o mais longe possível, para quem tem mobilidade reduzida, tremor ou mais idade não errar
 * o toque. Um botão sozinho vai à direita. Em tela estreita os botões empilham, com a primária embaixo e na largura toda.
 * Rótulos longos quebram em vez de estourar a folha. O host leva a classe `dv-sheet__foot`, que é o que o estilo e os testes enxergam.
 */
@Component({
  selector: 'dv-sheet-foot',
  templateUrl: './sheet-foot.html',
  host: { class: 'dv-sheet__foot' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DvSheetFoot {}
