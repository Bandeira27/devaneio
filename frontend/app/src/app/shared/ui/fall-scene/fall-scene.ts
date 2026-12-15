import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';

/** O que a cena conta: quem caiu e dá para salvar (a vela se apaga) ou quem morreu de verdade (a caveira cai). */
export type FallKind = 'down' | 'dead';

/**
 * A cena de quem caiu ou morreu: uma vela que se apaga (fora de combate, ainda dá para salvar) ou uma caveira
 * que cai, quica, rola e fica caída e torta (morte de verdade), cada um com uma placa com o nome. É uma camada por cima da coluna da
 * história, sem véu e sem bloquear a mesa (`pointer-events: none`), e é decoração: `aria-hidden`, porque o feed e a
 * faixa do grupo já dizem o que aconteceu. O estado final aparece **na hora**; com `animate` a vela se apaga ou a
 * caveira cai (só `transform` e `opacity`, quadros do sprite por `steps()`), e com `leaves` a camada sai sozinha depois
 * de 3 passos de leitura. Com movimento reduzido os tokens de duração caem a 1 ms e sobra o estado final. Os sprites
 * saem de `tools/gerar_vela.py` e `tools/gerar_caveira.py` (`public/sprites`). Vários nomes entram lado a lado,
 * escalonados em até 3 (`--dv-stagger`).
 */
@Component({
  selector: 'dv-fall-scene',
  templateUrl: './fall-scene.html',
  styleUrl: './fall-scene.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'aria-hidden': 'true',
    '[class.fall--animated]': 'animate()',
    '[class.fall--leaves]': 'leaves()',
    '[style.--fall-delay]': 'delay()',
  },
})
export class DvFallScene {
  readonly kind = input.required<FallKind>();
  /** Os nomes de quem caiu: um por figura. */
  readonly names = input.required<readonly string[]>();
  /** Encena a vela que se apaga ou a queda (só para o que acabou de chegar); sem isso, mostra só o estado final. */
  readonly animate = input(false, { transform: booleanAttribute });
  /** A camada sai sozinha depois de 3 passos de leitura; sem isso, fica até alguém tirá-la. */
  readonly leaves = input(false, { transform: booleanAttribute });
  /** Quando a cena começa (uma duração CSS): a vez dela na fila da história, depois do texto do evento. */
  readonly delay = input('0ms');

  protected readonly figures = computed(() =>
    this.names().map((name, index, all) => ({
      name,
      // Escalona em até 3: da terceira em diante as figuras entram juntas.
      order: Math.min(index, 2),
      // O rolo da caveira vai de -1 (todo para a esquerda) a 1 (todo para a direita). Sozinha, rola para a direita; com
      // várias, o rolo se espalha em passos iguais (com três, esquerda, no lugar e direita), então nenhuma repete a outra
      // e, da esquerda para a direita, nenhum par vizinho rola um para o outro.
      roll: all.length === 1 ? 1 : (2 * index) / (all.length - 1) - 1,
      // A pose em que ela termina (0 torta, 1 de costas, 2 deitada de lado): com várias, nenhuma termina igual à outra.
      pose: all.length === 1 ? 0 : all.length === 2 ? index * 2 : index % 3,
      dir: all.length === 1 || index >= (all.length - 1) / 2 ? 1 : -1,
    })),
  );
  protected readonly caption = computed(() =>
    this.kind() === 'down' ? 'caiu, ainda dá para salvar' : 'caiu de vez',
  );
}
