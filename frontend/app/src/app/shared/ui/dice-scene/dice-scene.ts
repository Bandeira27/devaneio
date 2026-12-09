import { booleanAttribute, ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * A cena do dado (um d20, ou dois d6 num teste de 2d6): uma mão low poly, de palma para baixo e com o dado envolto nos dedos, chacoalha, lança o dado numa
 * bandeja e ele cai num arco e pousa mostrando a face (o número já desenhado no sprite, um quadro por face). É decoração:
 * `aria-hidden`, sem foco, e o resultado vive no texto do evento (a cena nunca é a única informação). A face vem do motor
 * (`EventView.d20` ou `EventView.d6`); aqui só se encena. O dado pousado aparece **na hora** (estado final); com `animate` a mão e o dado
 * rolando passam por cima e somem, e com movimento reduzido os tokens de duração a reduzem a um quadro só. Os sprites
 * saem de `tools/gerar_dado.py`, `tools/gerar_d6.py` e `tools/gerar_mao.py` (`public/sprites`). Com dois d6, a mesma mão lança
 * os dois cubos, que pousam lado a lado (o segundo a rolar espelhado, para não girarem iguais).
 */
@Component({
  selector: 'dv-dice-scene',
  templateUrl: './dice-scene.html',
  styleUrl: './dice-scene.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[class.dice--animated]': 'animate()' },
})
export class DvDiceScene {
  /** A face que o motor sorteou num d20, de 1 a 20; sem ela, a cena espera `faces`. */
  readonly face = input<number | null>(null);
  /** As faces dos dois d6 de um teste de 2d6, de 1 a 6; quando vêm, valem no lugar do d20. */
  readonly faces = input<readonly [number, number] | null>(null);
  /** Encena a mão e o dado rolando (só para a rolagem que acabou de chegar); sem isso, mostra só o dado pousado. */
  readonly animate = input(false, { transform: booleanAttribute });
}
