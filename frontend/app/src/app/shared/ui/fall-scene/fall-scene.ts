import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';

/** O que a cena conta: quem caiu e dá para salvar (o peão tomba) ou quem morreu de verdade (a caveira cai). */
export type FallKind = 'down' | 'dead';

/**
 * A cena de quem caiu ou morreu: um peão de bronze que tomba (fora de combate, ainda dá para salvar) ou uma caveira
 * que cai, quica, rola e fica caída e torta (morte de verdade), cada um com uma placa com o nome. É uma camada por cima da coluna da
 * história, sem véu e sem bloquear a mesa (`pointer-events: none`), e é decoração: `aria-hidden`, porque o feed e a
 * faixa do grupo já dizem o que aconteceu. O estado final aparece **na hora**; com `animate` o peão tomba ou a
 * caveira cai (só `transform` e `opacity`, quadros do sprite por `steps()`), e com `leaves` a camada sai sozinha depois
 * de 3 passos de leitura. Com movimento reduzido os tokens de duração caem a 1 ms e sobra o estado final. Os sprites
 * saem de `tools/gerar_peao.py` e `tools/gerar_caveira.py` (`public/sprites`). Vários nomes entram lado a lado,
 * escalonados em até 3 (`--dv-stagger`).
 */
@Component({
  selector: 'dv-fall-scene',
  templateUrl: './fall-scene.html',
  styleUrl: './fall-scene.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'aria-hidden': 'true',
    '[class.fall--is-down]': "kind() === 'down'",
    '[class.fall--is-dead]': "kind() === 'dead'",
    '[class.fall--animated]': 'animate()',
    '[class.fall--leaves]': 'leaves()',
    '[style.--fall-delay]': 'delay()',
  },
})
export class DvFallScene {
  readonly kind = input.required<FallKind>();
  /** Os nomes de quem caiu: um por figura. */
  readonly names = input.required<readonly string[]>();
  /** Encena o tombo ou a queda (só para o que acabou de chegar); sem isso, mostra só o estado final. */
  readonly animate = input(false, { transform: booleanAttribute });
  /** A camada sai sozinha depois de 3 passos de leitura; sem isso, fica até alguém tirá-la. */
  readonly leaves = input(false, { transform: booleanAttribute });
  /** Quando a cena começa (uma duração CSS): a vez dela na fila da história, depois do texto do evento. */
  readonly delay = input('0ms');

  protected readonly figures = computed(() =>
    this.names().map((name, index) => ({
      name,
      // Escalona em até 3: da terceira em diante as figuras entram juntas.
      order: Math.min(index, 2),
    })),
  );
  protected readonly caption = computed(() =>
    this.kind() === 'down' ? 'caiu, ainda dá para salvar' : 'caiu de vez',
  );
}
