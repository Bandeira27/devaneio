import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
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
import { SIDES, edgeOf } from '@shared/game/map-route';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';
import { DvState } from '@shared/ui/state/state';
import type { MapLayer } from '../../editor-desk';
import { dragOnMap, type MapPoint } from './map-drag';

/** As três pontas de uma seta, a partir de onde ela encosta. */
const HEAD: Record<MapArrow['turn'], string> = {
  right: 'l-0.7 -0.45v0.9z',
  left: 'l0.7 -0.45v0.9z',
  down: 'l-0.45 -0.7h0.9z',
  up: 'l-0.45 0.7h0.9z',
};

type Side = (typeof SIDES)[number];

/** Um arrasto em curso. */
interface Drag {
  from: MapCard;
  start: MapPoint;
  tip: MapPoint;
  targets: ReadonlySet<MapCard>;
  over: MapCard | null;
}

/**
 * O mapa do Mundo: um cartão por local (ou marco e fato) e as linhas entre eles. Só desenha e avisa; onde cada coisa fica
 * vem pronto em `map` (`shared/game/world-map.ts`), e quem abre o item é a tela.
 *
 * O quadro tem o tamanho do conteúdo e rola dentro de um teto. Ao abrir, e quando o item aberto muda, ele rola até o
 * cartão dele; editar ou ligar não o tira de onde a pessoa está. `holder` é o local em que está o NPC aberto, que não tem cartão.
 *
 * Ligar: arrasta-se do ponto num dos quatro lados de um cartão até outro. Enquanto se arrasta, só os que `canLink` aceita ficam acesos;
 * soltar no vazio, ou Esc, desiste. O ponto é só do ponteiro: por teclado e leitor de tela liga-se pelo "+" das ligações, ao
 * lado, que faz o mesmo.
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
  /** Está tudo na arrumação calculada: não há o que organizar. */
  readonly tidy = input(true);
  /** Dá para ligar o primeiro ao segundo? */
  readonly canLink = input<(from: ItemRef, to: ItemRef) => boolean>(() => false);
  readonly layerChange = output<MapLayer>();
  readonly picked = output<MapCard>();
  /** Arrastou de um cartão até outro. */
  readonly linked = output<{ from: MapCard; to: MapCard }>();
  /** Pediu a arrumação calculada de volta. */
  readonly organize = output();
  /** Pediu um local ou marco novo, conforme a camada. */
  readonly create = output();

  private readonly injector = inject(Injector);
  private readonly canvas = viewChild<ElementRef<HTMLElement>>('canvas');
  private readonly frame = viewChild<ElementRef<HTMLElement>>('frame');
  protected readonly size = CARD;
  protected readonly head = HEAD;
  protected readonly sides = SIDES;
  protected readonly edgeOf = edgeOf;

  /** Os cartões na ordem em que se leem: por coluna, de cima para baixo. */
  protected readonly cards = computed(() =>
    [...this.map().cards].sort((a, b) => a.x - b.x || a.y - b.y),
  );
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
   * Qual cartão está aceso, pela posição na lista e quantos há: o id não serve, porque acompanha o nome enquanto se digita, e
   * o quadro voltaria a ele a cada tecla.
   */
  private readonly litPlace = computed(() => {
    const card = this.lit();
    return card === null
      ? ''
      : `${this.layer()} ${card.kind} ${card.position} ${this.cards().length}`;
  });

  /** Um dedo já puxa um ponto: outro não começa um segundo arrasto. */
  private dragging = false;
  /** Encerra o arrasto em curso, se há um. */
  private cancelDrag: () => void = () => undefined;
  /** O arrasto em curso: de onde sai, onde está a ponta, quem aceita e quem está embaixo dela. */
  protected readonly drag = signal<Drag | null>(null);
  protected readonly thread = computed(() => {
    const drag = this.drag();
    if (drag === null) {
      return '';
    }
    return `M${drag.start.x} ${drag.start.y}L${drag.tip.x} ${drag.tip.y}`;
  });

  constructor() {
    effect(() => {
      if (this.litPlace() !== '' && this.frame() !== undefined) {
        afterNextRender(() => this.center(untracked(this.lit)), { injector: this.injector });
      }
    });
    // Os cartões de um arrasto são os do mapa em que ele começou: se o mapa muda, ele acaba.
    effect(() => {
      this.map();
      this.cancelDrag();
    });
    inject(DestroyRef).onDestroy(() => this.cancelDrag());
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

  /** Se o cartão não está inteiro à vista, rola só o quadro, sem mexer na página, até ele ficar no meio. */
  private center(card: MapCard | null): void {
    const frame = this.frame()?.nativeElement;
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
      frame.scrollLeft = (card.x + CARD.width / 2) * rem - frame.clientWidth / 2;
      frame.scrollTop = (card.y + CARD.height / 2) * rem - frame.clientHeight / 2;
    }
  }

  protected arrange(): void {
    if (!this.tidy()) {
      this.organize.emit();
      afterNextRender(() => this.center(this.lit()), { injector: this.injector });
    }
  }

  /** O ponto só aparece em cartão que se liga arrastando: local e marco, não fato. */
  protected hasPort(card: MapCard): boolean {
    return !this.locked() && card.kind !== 'fact';
  }

  protected startDrag(event: PointerEvent, from: MapCard, side: Side): void {
    const [frame, canvas] = [this.frame()?.nativeElement, this.canvas()?.nativeElement];
    if (event.button !== 0 || !frame || !canvas || this.dragging) {
      return;
    }
    const targets = new Set(this.cards().filter((card) => this.canLink()(from, card)));
    const at = (tip: MapPoint): Drag => {
      const over = [...targets].find((card) => holds(card, tip)) ?? null;
      return { from, start: edgeOf(from, side), tip, targets, over };
    };
    this.dragging = true;
    this.cancelDrag = dragOnMap(event, frame, canvas, {
      moved: (tip) => this.drag.set(at(tip)),
      dropped: (tip) => {
        const { over } = at(tip);
        this.endDrag();
        if (over !== null) {
          this.linked.emit({ from, to: over });
        }
      },
      cancelled: () => this.endDrag(),
    });
  }

  private endDrag(): void {
    this.dragging = false;
    this.drag.set(null);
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
      const index = this.cards().indexOf(next);
      this.frame()?.nativeElement.querySelectorAll<HTMLElement>('.card')[index]?.focus();
    }
  }
}

function holds(card: MapCard, { x, y }: MapPoint): boolean {
  return x >= card.x && x <= card.x + CARD.width && y >= card.y && y <= card.y + CARD.height;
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
