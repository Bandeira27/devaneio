import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  ElementRef,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { FeedDraft, FeedItem, RollScene } from '@shared/game/feed';
import { DvDiceOverlay } from '@shared/ui/dice-overlay/dice-overlay';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvOrnament } from '@shared/ui/ornament/ornament';
import { DvState } from '@shared/ui/state/state';
import { BUTTON_MIN_VISIBLE_MS, PENDING_SHOW_AFTER_MS, pendingGate } from '@shared/ui/pending-gate';

/**
 * O fluxo da mesa: narração em destaque, a linha mecânica logo abaixo, falas do mestre como citação e, entre os turnos,
 * um cabeçalho de capítulo com ornamento. O que já passou desbota. Quem decide **quando** um texto novo aparece é a
 * fila da mesa (`RevealQueue`): este componente só recebe o que já pode ser visto, faz a tinta nova entrar e leva a
 * tela, com rolagem suave, a cada item que aparece. O leitor de tela só anuncia o que chega depois do carregamento
 * inicial.
 */
@Component({
  selector: 'dv-feed-list',
  imports: [DvBadge, DvDiceOverlay, DvState, DvOrnament],
  templateUrl: './feed-list.html',
  styleUrl: './feed-list.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FeedList {
  readonly items = input.required<readonly FeedItem[]>();
  /** A carga inicial já chegou: o que vem depois é novidade (anima e é anunciado). */
  readonly loaded = input(false);
  /**
   * A carga inicial abre no alto, não no fim da história: a partida terminou e o cartão de desfecho, que mora no alto da
   * mesa, é o que se vê primeiro. Sem isso a rolagem ao fim vence a do cartão (no celular ele ficava fora da tela).
   */
  readonly openAtTop = input(false);
  /**
   * A cena do dado que está na tela agora (`null` sem rolagem). Quem decide quando ela vem é a fila da mesa
   * (`RevealQueue`): ela começa na vez da rolagem, e o texto do resultado só entra quando o dado pousa.
   */
  readonly scene = input<RollScene | null>(null);
  /**
   * A narração ainda em escrita (`null` sem nenhuma). Aparece no fim da história, pedaço a pedaço; o leitor de tela
   * ouve só o aviso de que o mestre escreve, e o texto quando ele vira evento (sem ler duas vezes).
   */
  readonly draft = input<FeedDraft | null>(null);
  /** O aviso de escrita espera para aparecer e, à vista, fica um mínimo: uma resposta rápida não o faz piscar. */
  protected readonly writing = pendingGate(
    computed(() => this.draft()?.interrupted === false),
    { showAfterMs: PENDING_SHOW_AFTER_MS, minVisibleMs: BUTTON_MIN_VISIBLE_MS },
  );
  /** Itens já lidos enquanto o mestre os escrevia: chegam sem a tinta nova. */
  readonly still = input<ReadonlySet<string>>(new Set());
  /** A cena `key` saiu da tela (some sozinha ou foi dispensada). */
  readonly sceneClosed = output<string>();
  private readonly end = viewChild.required<ElementRef<HTMLElement>>('end');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private count = 0;
  private initial: ReadonlySet<string> | null = null;
  private announceTimer: ReturnType<typeof setTimeout> | undefined;
  /** Só depois da carga inicial a região anuncia: o log não lê 50 itens de uma vez. */
  protected readonly announce = signal(false);

  /** Só o que chegou depois do carregamento anima a "tinta nova": a carga inicial e a reconexão entram sem animar. */
  protected isNew(key: string): boolean {
    return this.initial !== null && !this.initial.has(key) && !this.still().has(key);
  }

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.announceTimer));
    effect(() => {
      const items = this.items();
      if (this.initial === null && this.loaded()) {
        this.initial = new Set(items.map((item) => item.key));
        this.announceTimer = setTimeout(() => this.announce.set(true));
      }
      const grew = items.length > this.count;
      const first = this.count === 0;
      this.count = items.length;
      if (!grew) {
        return;
      }
      if (first || this.initial === null) {
        if (!this.openAtTop()) {
          this.scrollToEnd(false); // a carga inicial abre no fim da história, sem animar
        }
      } else {
        this.follow(items);
      }
    });
  }

  /** Leva a tela ao pé do feed a cada frase nova da narração em escrita. */
  private readonly followDraft = effect(() => {
    if (this.draft()?.pieces.length) {
      queueMicrotask(() =>
        this.end().nativeElement.scrollIntoView?.({ block: 'nearest', behavior: scrollBehavior() }),
      );
    }
  });

  /** Leva a tela, suavemente, ao último item que acabou de aparecer (o texto, não o marcador de turno). */
  private follow(items: readonly FeedItem[]): void {
    const last = [...items].reverse().find((item) => item.type !== 'turn');
    if (last === undefined) {
      return;
    }
    queueMicrotask(() => {
      const element = this.host.nativeElement.querySelector(`[data-key="${CSS.escape(last.key)}"]`);
      element?.scrollIntoView?.({ block: 'nearest', behavior: scrollBehavior() });
    });
  }

  /** Leva a tela ao fim do feed; `smooth` só quando há movimento a mostrar. */
  scrollToEnd(smooth = true): void {
    queueMicrotask(() =>
      this.end().nativeElement.scrollIntoView?.({
        block: 'end',
        behavior: smooth ? scrollBehavior() : 'auto',
      }),
    );
  }
}

/** A rolagem até um texto novo é suave; com movimento reduzido, direta (o que espera é a fila, não o olho). */
function scrollBehavior(): ScrollBehavior {
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}
