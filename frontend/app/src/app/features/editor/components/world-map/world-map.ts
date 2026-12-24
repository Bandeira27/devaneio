import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import type { ItemRef } from '@shared/game/links';
import {
  CARD,
  type MapArrow,
  type MapCard,
  type MapLine,
  type WorldMap,
} from '@shared/game/world-map';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';
import { DvState } from '@shared/ui/state/state';
import type { MapLayer } from '../../editor-desk';

/** As três pontas de uma seta, a partir de onde ela encosta. */
const HEAD: Record<MapArrow['turn'], string> = {
  right: 'l-0.7 -0.45v0.9z',
  left: 'l0.7 -0.45v0.9z',
  down: 'l-0.45 -0.7h0.9z',
  up: 'l-0.45 0.7h0.9z',
};

/** Uma linha na tela: a mesma `key` é a mesma linha no mesmo caminho. */
interface DrawnLine extends MapLine {
  key: string;
  fresh: boolean;
}

/** Uma ligação em curso: o primeiro cartão escolhido, ou `null` se falta escolhê-lo. */
interface Linking {
  from: MapCard | null;
}

/**
 * O mapa do Mundo: um cartão por local (ou marco e fato) e as linhas entre eles. Só desenha e avisa; onde cada coisa fica
 * vem pronto em `map` (`shared/game/world-map.ts`), e quem abre o item é a tela.
 *
 * O quadro tem o tamanho do conteúdo e rola dentro de um teto. Ao abrir, e quando o item aberto muda, ele rola até o
 * cartão dele; escrever na ficha não o tira de onde a pessoa está. Ligar rearruma o mapa: os cartões deslizam até o lugar novo, e o aceso segue à vista. `holder` é o local em que está o NPC aberto, que não tem cartão.
 *
 * Ligar: o botão "Ligar" e um clique em cada cartão; o item aberto já conta como o primeiro, se há a quem ligá-lo. Enquanto isso,
 * só os que servem ficam acesos. Clicar de novo no primeiro o solta, e Esc ou "Cancelar" desiste.
 *
 * Teclado: o mapa é uma parada só; as setas vão ao cartão mais perto naquela direção e Enter o abre. Leitor de tela: cada
 * cartão diz quem está nele e a que se liga; as linhas são decoração. Tudo o que está aqui também está na vista em lista.
 */
@Component({
  selector: 'dv-world-map',
  imports: [DvButton, DvIcon, DvState, DvTooltip],
  templateUrl: './world-map.html',
  styleUrl: './world-map.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorldMapView {
  readonly map = input.required<WorldMap>();
  readonly layer = input.required<MapLayer>();
  readonly open = input<ItemRef | null>(null);
  /** O id do local em que está o NPC aberto, ou `''`. */
  readonly holder = input('');
  readonly locked = input(false);
  /** O que está ao lado do mapa já mostra o baú de vazio: aqui fica só a mensagem. */
  readonly plainEmpty = input(false);
  /** Dá para ligar o primeiro ao segundo? */
  readonly canLink = input<(from: ItemRef, to: ItemRef) => boolean>(() => false);
  readonly layerChange = output<MapLayer>();
  readonly picked = output<MapCard>();
  /** Escolheu dois cartões para ligar, nesta ordem. */
  readonly linked = output<{ from: MapCard; to: MapCard }>();
  /** Pediu um local ou marco novo, conforme a camada. */
  readonly create = output();

  private readonly injector = inject(Injector);
  private readonly frame = viewChild<ElementRef<HTMLElement>>('frame');
  protected readonly size = CARD;
  protected readonly head = HEAD;

  /**
   * Os cartões na ordem da lista, que não muda quando o mapa se arruma: um elemento que troca de lugar no documento perderia o
   * foco e apareceria no lugar novo sem deslizar.
   */
  protected readonly cards = computed(() =>
    [...this.map().cards].sort((a, b) => a.kind.localeCompare(b.kind) || a.position - b.position),
  );
  /** As linhas, e quais mudaram de caminho com o mapa já aberto: só essas surgem aos poucos, com os cartões a caminho. */
  protected readonly lines = linkedSignal<{ map: WorldMap; layer: MapLayer }, DrawnLine[]>({
    source: () => ({ map: this.map(), layer: this.layer() }),
    computation: ({ map, layer }, before) => {
      const same = before?.source.layer === layer;
      const old = new Map(same ? before.value.map((line) => [line.key, line]) : []);
      return map.lines.map((line) => {
        const key = `${line.from}>${line.to} ${line.style} ${line.d}`;
        return { ...line, key, fresh: old.get(key)?.fresh ?? same };
      });
    },
  });
  /** O cartão aceso: o do item aberto ou, para um NPC, o do local em que ele está. */
  protected readonly lit = computed(() => {
    const open = this.open();
    return (
      this.cards().find((c) => c.kind === open?.kind && c.id === open.id) ??
      this.cards().find((c) => c.kind === 'location' && c.id === this.holder()) ??
      null
    );
  });
  /** O cartão que o Tab alcança; as setas o mudam. */
  protected readonly at = linkedSignal(() => this.lit() ?? this.cards()[0] ?? null);

  /**
   * Qual cartão está aceso, pela posição na lista, com quantos cartões e linhas há: o id não serve, porque acompanha o nome enquanto se digita, e
   * o quadro voltaria a ele a cada tecla.
   */
  private readonly litPlace = computed(() => {
    const card = this.lit();
    return card === null
      ? ''
      : `${this.layer()} ${card.kind} ${card.position} ${this.cards().length} ${this.map().lines.length}`;
  });

  protected readonly linking = signal<Linking | null>(null);
  /** Os cartões que se ligam a algum outro que ainda não têm. */
  private readonly starters = computed(
    () => new Set(this.cards().filter((card) => this.targetsOf(card).size > 0)),
  );
  protected readonly nothingToLink = computed(() => this.starters().size === 0);
  /** Os que se podem escolher agora, ligando: o primeiro cartão ou, com ele, a quem ele se liga. */
  protected readonly choices = computed<ReadonlySet<MapCard>>(() => {
    const linking = this.linking();
    return linking?.from ? this.targetsOf(linking.from) : this.starters();
  });
  protected readonly ask = computed(() => {
    const from = this.linking()?.from;
    return from ? `Escolha a quem ligar “${from.label}”.` : 'Escolha o primeiro dos dois.';
  });

  /** A camada em que o quadro já parou uma vez. */
  private shownLayer: MapLayer | null = null;

  constructor() {
    effect(() => {
      if (this.litPlace() !== '' && this.frame() !== undefined) {
        afterNextRender(() => this.center(untracked(this.lit)), { injector: this.injector });
      }
    });
    // Os cartões escolhidos são os do mapa em que se começou: se o mapa muda, a ligação acaba.
    effect(() => {
      this.map();
      untracked(() => this.linking.set(null));
    });
    effect((onCleanup) => {
      if (this.linking() !== null) {
        const leave = (event: KeyboardEvent): void => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            this.linking.set(null);
          }
        };
        document.addEventListener('keydown', leave, true);
        onCleanup(() => document.removeEventListener('keydown', leave, true));
      }
    });
  }

  protected isOpen(card: MapCard): boolean {
    const open = this.open();
    return card.kind === open?.kind && card.id === open.id;
  }

  /** A linha chega ao cartão aceso? */
  protected near(line: MapLine): boolean {
    const lit = this.lit();
    const key = lit === null ? '' : `${lit.kind}:${lit.id}`;
    return line.from === key || line.to === key;
  }

  protected linksOf(card: MapCard): string {
    return card.links.length === 0 ? 'Não se liga a nada.' : `Liga-se a ${card.links.join(', ')}.`;
  }

  /**
   * Se o cartão não está inteiro à vista, rola só o quadro, sem mexer na página, até ele ficar no meio. Com o mapa já à vista a
   * rolagem é suave, para se ver de onde se saiu; ao abrir, ao trocar de camada e com movimento reduzido, direta.
   */
  private center(card: MapCard | null): void {
    const frame = this.frame()?.nativeElement;
    const smooth = this.shownLayer === this.layer() && !prefersStillness();
    this.shownLayer = this.layer();
    if (frame && card !== null) {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const inside = (from: number, size: number, scrolled: number, room: number): boolean =>
        from * rem >= scrolled && (from + size) * rem <= scrolled + room;
      if (
        inside(card.x, CARD.width, frame.scrollLeft, frame.clientWidth) &&
        inside(card.y, CARD.height, frame.scrollTop, frame.clientHeight)
      ) {
        return; // quem clica num cartão não o vê fugir do ponteiro
      }
      frame.scrollTo?.({
        left: (card.x + CARD.width / 2) * rem - frame.clientWidth / 2,
        top: (card.y + CARD.height / 2) * rem - frame.clientHeight / 2,
        behavior: smooth ? 'smooth' : 'auto',
      });
    }
  }

  private targetsOf(from: MapCard): ReadonlySet<MapCard> {
    return new Set(this.cards().filter((card) => this.canLink()(from, card)));
  }

  /** O botão "Ligar", que ligando é "Cancelar". O foco vai ao mapa, para as setas acharem o cartão. */
  protected toggleLink(): void {
    if (this.linking() !== null) {
      this.linking.set(null);
    } else if (!this.nothingToLink()) {
      const lit = this.lit();
      this.linking.set({ from: lit !== null && this.starters().has(lit) ? lit : null });
      const at = this.at();
      if (at !== null) {
        this.focusCard(at);
      }
    }
  }

  /** Um clique num cartão abre-o ou, ligando, escolhe-o. */
  protected choose(card: MapCard): void {
    const linking = this.linking();
    if (linking === null) {
      this.picked.emit(card);
    } else if (card === linking.from) {
      this.linking.set({ from: null });
    } else if (this.choices().has(card)) {
      if (linking.from === null) {
        this.linking.set({ from: card });
      } else {
        this.linking.set(null);
        this.linked.emit({ from: linking.from, to: card });
      }
    }
  }

  private focusCard(card: MapCard): void {
    const cards = this.frame()?.nativeElement.querySelectorAll<HTMLElement>('.card');
    cards?.[this.cards().indexOf(card)]?.focus();
  }

  protected key(event: KeyboardEvent, from: MapCard): void {
    const turn = {
      ArrowRight: [1, 0],
      ArrowLeft: [-1, 0],
      ArrowDown: [0, 1],
      ArrowUp: [0, -1],
    }[event.key];
    if (turn === undefined) {
      return;
    }
    event.preventDefault();
    const next = nearest(this.cards(), from, turn[0] ?? 0, turn[1] ?? 0);
    if (next !== null) {
      this.at.set(next);
      this.focusCard(next);
    }
  }
}

function prefersStillness(): boolean {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** O cartão mais perto numa direção: vale mais estar na mesma linha (ou coluna) do que perto em linha reta. */
function nearest(cards: readonly MapCard[], from: MapCard, dx: number, dy: number): MapCard | null {
  let best: MapCard | null = null;
  let least = Infinity;
  for (const card of cards) {
    const along = (card.x - from.x) * dx + (card.y - from.y) * dy;
    const aside = Math.abs((card.x - from.x) * dy) + Math.abs((card.y - from.y) * dx);
    if (card !== from && along > 0 && along + aside * 2 < least) {
      best = card;
      least = along + aside * 2;
    }
  }
  return best;
}
