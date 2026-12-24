import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvState } from '@shared/ui/state/state';
import { Desk, type Ref } from './desk';

interface Node extends Ref {
  label: string;
  note: string;
  x: number;
  y: number;
}

/** Os ids de uma condição que é "tal marco concluído", em qualquer nível. */
function beatsIn(value: unknown): string[] {
  return [...JSON.stringify(value).matchAll(/"beat_id":"([^"]+)"/g)].map((m) => m[1] ?? '');
}

/** Põe cada item na coluna do seu passo (a distância até o começo) e espalha os da mesma coluna na altura. */
function place(items: (Ref & { label: string; note: string; step: number })[]): Node[] {
  const steps = Math.max(0, ...items.map((i) => i.step)) + 1;
  return items.map((item) => {
    const column = items.filter((other) => other.step === item.step);
    return {
      kind: item.kind,
      id: item.id,
      label: item.label,
      note: item.note,
      x: ((item.step + 0.5) / steps) * 100,
      y: ((column.indexOf(item) + 0.5) / column.length) * 100,
    };
  });
}

/** O mapa do Mundo: os locais com quem está neles, ou a trama (marcos e o que revelam). Escolher abre a ficha ao lado. */
@Component({
  selector: 'dv-demo-map',
  imports: [DvButton, DvIcon, DvState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar">
      <div class="bar__group" role="group" aria-labelledby="mapa-mostra">
        <span class="dv-note" id="mapa-mostra">Mostrar no mapa:</span>
        <button
          type="button"
          class="layer"
          [attr.aria-pressed]="desk.layer() === 'locais'"
          (click)="layer('locais')"
        >
          <dv-icon name="map" size="sm" />Locais e caminhos
        </button>
        <button
          type="button"
          class="layer"
          [attr.aria-pressed]="desk.layer() === 'trama'"
          (click)="layer('trama')"
        >
          <dv-icon name="go" size="sm" />Trama
        </button>
      </div>
      @if (!desk.locked()) {
        <button dvButton dvSize="sm" type="button" (click)="add()">
          <dv-icon name="add" size="sm" />{{ desk.layer() === 'locais' ? 'Local' : 'Marco' }}
        </button>
      }
    </div>
    @if (nodes().length === 0) {
      <dv-state>
        {{
          desk.layer() === 'locais'
            ? 'Ainda não há locais. Crie o primeiro e o mapa começa por ele.'
            : 'Ainda não há marcos. Crie o primeiro e a trama começa por ele.'
        }}
      </dv-state>
    } @else {
      <div class="scroll" role="region" aria-label="Mapa" tabindex="0">
        <div class="map">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            @for (edge of edges(); track $index) {
              <line
                [attr.x1]="edge.a.x"
                [attr.y1]="edge.a.y"
                [attr.x2]="edge.b.x"
                [attr.y2]="edge.b.y"
                [class.reveals]="edge.b.kind === 'fact'"
                [class.near]="desk.isOpen(edge.a) || desk.isOpen(edge.b)"
              />
            }
          </svg>
          @for (node of nodes(); track node.kind + node.id) {
            <button
              type="button"
              class="node"
              [class.node--fact]="node.kind === 'fact'"
              [class.node--holds]="node.id === holder()"
              [style.left.%]="node.x"
              [style.top.%]="node.y"
              [attr.aria-current]="desk.isOpen(node) ? 'true' : null"
              (click)="desk.show(node); picked.emit()"
            >
              <span>{{ node.label }}</span>
              @if (node.note) {
                <small>{{ node.note }}</small>
              }
              @if (node.id === holder()) {
                <span class="dv-visually-hidden">é onde está o NPC aberto</span>
              }
            </button>
          }
        </div>
      </div>
      <p class="dv-note">
        {{
          desk.layer() === 'locais'
            ? 'Cada linha é um caminho. Embaixo do nome, quem está lá no começo.'
            : 'Da esquerda para a direita: a ordem dos marcos. O tracejado leva ao fato que o marco revela.'
        }}
      </p>
    }
  `,
  styles: `
    :host {
      display: grid;
      align-content: start;
      min-width: 0;
    }
    .bar,
    .bar__group {
      display: flex;
      flex-wrap: wrap;
      gap: var(--dv-space-2);
    }
    /* A barra é do quadro do mapa (mesma superfície, colada nele): diz o que ele mostra, não troca de tela. */
    .bar {
      align-items: center;
      justify-content: space-between;
      padding: var(--dv-space-2) var(--dv-space-3);
      border-bottom: var(--dv-border-width) solid var(--dv-line);
      background: var(--dv-surface-1);
    }
    .bar__group {
      align-items: center;
    }
    .layer {
      display: inline-flex;
      align-items: center;
      gap: var(--dv-space-2);
      min-height: var(--dv-control-height);
      padding: 0 var(--dv-space-2);
      border: 0;
      border-bottom: var(--dv-border-width-strong) solid transparent;
      background: transparent;
      color: var(--dv-text-muted);
      font: inherit;
      cursor: pointer;
    }
    .layer[aria-pressed='true'] {
      border-color: var(--dv-accent);
      color: var(--dv-text);
    }
    .scroll {
      overflow: auto;
      background: var(--dv-surface-1);
    }
    .map {
      position: relative;
      min-width: 44rem;
      height: 32rem;
    }
    .dv-note:last-child {
      padding-top: var(--dv-space-2);
    }
    svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
    line {
      stroke: var(--dv-bronze);
      stroke-width: var(--dv-border-width-strong);
      vector-effect: non-scaling-stroke;
    }
    line.reveals {
      stroke-dasharray: 6 6;
    }
    line.near {
      stroke: var(--dv-accent);
    }
    .node {
      position: absolute;
      display: grid;
      gap: var(--dv-space-1);
      width: max-content;
      max-width: 11rem;
      min-height: var(--dv-touch);
      padding: var(--dv-space-2) var(--dv-space-3);
      transform: translate(-50%, -50%);
      border: 0;
      box-shadow: var(--dv-frame-button-shadow);
      background: var(--dv-surface-3);
      color: var(--dv-text);
      font: inherit;
      text-align: center;
      overflow-wrap: anywhere;
      cursor: pointer;
    }
    .node--holds,
    .node[aria-current] {
      box-shadow: var(--dv-frame-button-on-shadow);
    }
    .node--fact {
      border: var(--dv-border-width) dashed var(--dv-border-control);
      box-shadow: none;
      background: var(--dv-surface-2);
      font-size: var(--dv-text-note);
    }
    .node small {
      color: var(--dv-text-muted);
      font-size: var(--dv-text-note);
    }
    @media (pointer: coarse) {
      .layer {
        min-height: var(--dv-touch);
      }
    }
    /* Com a ficha ao lado, o mapa acompanha a página: uma ficha longa não deixa um vazio embaixo dele. */
    @media (min-width: 56rem) {
      :host {
        position: sticky;
        top: var(--desk-top);
        align-self: start;
      }
      .map {
        height: clamp(
          20rem,
          calc(100dvh - 21rem),
          40rem
        ); /* cabe inteiro já ao abrir, com o título e as abas acima */
      }
    }
  `,
})
export class DemoMap {
  /** Criou um item: o nome dele, na ficha, recebe o foco. */
  readonly created = output();
  /** Escolheu um item: a ficha dele, ao lado, precisa aparecer do começo. */
  readonly picked = output();
  protected readonly desk = inject(Desk);

  /** O local do NPC aberto na ficha: ele não é um nó, mas o mapa mostra onde está. */
  protected readonly holder = computed(() => {
    const { kind, id } = this.desk.open();
    return this.desk.layer() === 'locais' && kind === 'npc'
      ? (this.desk.campaign().npcs.find((n) => n.id === id)?.location_id ?? '')
      : '';
  });

  protected readonly nodes = computed<Node[]>(() => {
    const c = this.desk.campaign();
    if (this.desk.layer() === 'locais') {
      const steps = new Map<string, number>();
      let ring = c.locations.some((l) => l.id === c.start_location_id)
        ? [c.start_location_id]
        : c.locations.slice(0, 1).map((l) => l.id);
      for (let step = 0; ring.length > 0; step++) {
        ring.forEach((id) => steps.set(id, step));
        ring = c.locations
          .filter((l) => ring.includes(l.id))
          .flatMap((l) => l.connections)
          .filter((id, i, all) => !steps.has(id) && all.indexOf(id) === i);
      }
      return place(
        c.locations.map((l) => {
          const here = c.npcs.filter((n) => n.location_id === l.id).map((n) => n.name);
          const more = here.length > 3 ? ` e mais ${here.length - 3}` : '';
          return {
            kind: 'location',
            id: l.id,
            label: l.name || '(sem nome)',
            note: here.slice(0, 3).join(', ') + more,
            step: steps.get(l.id) ?? 0,
          };
        }),
      );
    }
    const stepOf = (id: string, seen: string[] = []): number => {
      const needs = c.beats.find((b) => b.id === id)?.requires ?? [];
      return seen.includes(id)
        ? 0
        : Math.max(0, ...needs.map((need) => stepOf(need, [...seen, id]) + 1));
    };
    return place([
      ...c.beats.map((b) => ({
        kind: 'beat' as const,
        id: b.id,
        label: b.title || '(sem título)',
        note: '',
        step: stepOf(b.id),
      })),
      ...c.facts
        .filter((f) => beatsIn(f.reveal_when).length > 0)
        .map((f) => ({
          kind: 'fact' as const,
          id: f.id,
          label: f.text,
          note: '',
          step: stepOf(beatsIn(f.reveal_when)[0] ?? '') + 1,
        })),
    ]);
  });

  protected readonly edges = computed(() => {
    const c = this.desk.campaign();
    const pairs =
      this.desk.layer() === 'locais'
        ? c.locations.flatMap((l) =>
            l.connections
              .filter(
                (to) =>
                  l.id < to || !c.locations.find((o) => o.id === to)?.connections.includes(l.id),
              )
              .map((to) => [l.id, to]),
          )
        : [
            ...c.beats.flatMap((b) => b.requires.map((need) => [need, b.id])),
            ...c.facts.flatMap((f) => beatsIn(f.reveal_when).map((from) => [from, f.id])),
          ];
    return pairs.flatMap(([from, to]) => {
      const a = this.nodes().find((n) => n.id === from);
      const b = this.nodes().find((n) => n.id === to);
      return a && b ? [{ a, b }] : [];
    });
  });

  protected layer(layer: 'locais' | 'trama'): void {
    this.desk.layer.set(layer);
    const first = this.desk.entries(layer === 'locais' ? 'location' : 'beat')[0];
    if (first) {
      this.desk.open.set({ kind: first.kind, id: first.id });
    }
  }

  protected add(): void {
    const kind = this.desk.layer() === 'locais' ? 'location' : 'beat';
    const id = this.desk.create(kind, kind === 'location' ? 'Novo local' : 'Novo marco');
    this.desk.open.set({ kind, id });
    this.created.emit();
  }
}
