import { Component, inject, input, type AfterViewInit } from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP } from '../../../testing/screen';
import { story } from '../../../testing/story';
import { DvButton } from '../button/button';
import { DvField } from '../field/field';
import { DvInput } from '../field/input';
import { isWide } from '../wide';
import { SHEET_DATA, Sheet } from './sheet';
import { DvSheetFoot } from './sheet-foot';
import { DvSheetHead } from './sheet-head';

/**
 * Protótipo da folha do celular com cara de drawer (#129, subtarefa #130): a alça no topo e o que se vê enquanto se
 * arrasta. A alça ainda não existe no `Sheet`: a story usa a folha de verdade e põe a alça no conteúdo, só quando a
 * tela é estreita (é o que a implementação fará: a alça é da folha do pé da tela, nunca do diálogo largo nem da gaveta).
 * O arrasto e o teclado são estados congelados: a story desloca a folha e reserva o espaço do teclado.
 */
type Kind = 'short' | 'long' | 'form';
type Stage = 'rest' | 'drag' | 'keyboard';

/** O que a folha de exemplo mostra: o tipo de corpo. */
interface DrawerData {
  kind: Kind;
}

/** A folha de exemplo: a alça (só em tela estreita), o cabeçalho de sempre e um de três corpos. */
@Component({
  selector: 'dv-demo-drawer-sheet',
  imports: [DvSheetHead, DvSheetFoot, DvButton, DvField, DvInput],
  styles: `
    /* A alça mora na faixa de cima do cabeçalho (que é preso): fica à vista também quando a folha rola. Duas barras
       paralelas, como uma pegada, e o ponteiro de mão que agarra; o cabeçalho inteiro também arrasta. */
    .handle {
      display: block;
      position: sticky;
      top: calc(-1 * (var(--dv-space-4) - var(--dv-space-1)));
      z-index: calc(var(--dv-z-sticky) + 1);
      width: calc(var(--dv-pixel) * 28);
      height: calc(var(--dv-pixel) * 9);
      margin: calc(-1 * (var(--dv-space-4) - var(--dv-space-2))) auto calc(var(--dv-pixel) * -9);
      cursor: grab;
    }
    .handle:active {
      cursor: grabbing;
    }
    .handle::before,
    .handle::after {
      content: '';
      position: absolute;
      inset-inline: 0;
      height: calc(var(--dv-pixel) * 3);
      background: var(--dv-text);
    }
    .handle::before {
      top: 0;
    }
    .handle::after {
      bottom: 0;
    }
  `,
  template: `
    @if (narrow) {
      <span class="handle" aria-hidden="true"></span>
    }
    <dv-sheet-head [title]="title" />
    @switch (data.kind) {
      @case ('short') {
        <p class="dv-note">Escolha para onde ir. A folha cabe inteira na tela.</p>
        <dv-sheet-foot>
          <button dvButton="primary" type="button">Ir</button>
        </dv-sheet-foot>
      }
      @case ('long') {
        @for (n of lines; track n) {
          <p class="dv-note">Linha {{ n }} do conteúdo, para passar da altura da tela.</p>
        }
        <dv-sheet-foot>
          <button dvButton type="button">Cancelar</button>
          <button dvButton="primary" type="button">Confirmar</button>
        </dv-sheet-foot>
      }
      @case ('form') {
        <form class="dv-stack" (submit)="$event.preventDefault()">
          <dv-field
            label="O que você diz ou faz"
            hint="O mestre responde e resolve a ação por você."
          >
            <textarea dvInput cdkFocusInitial rows="3"></textarea>
          </dv-field>
          <dv-sheet-foot>
            <button dvButton="primary" type="submit">Enviar</button>
          </dv-sheet-foot>
        </form>
      }
    }
  `,
})
class DemoDrawerSheet {
  protected readonly data = inject(SHEET_DATA) as DrawerData;
  protected readonly narrow = !isWide();
  protected readonly lines = Array.from({ length: 40 }, (_, i) => i + 1);
  protected readonly title = this.data.kind === 'form' ? 'Falar' : 'Ir para';
}

/** Abre a folha de exemplo, deixa-a arrastável pela alça e pelo cabeçalho e, conforme o estado, a desloca ou reserva o espaço do teclado. */
@Component({
  selector: 'dv-demo-drawer-open',
  styles: `
    .keyboard {
      position: fixed;
      inset: auto 0 0;
      height: 36dvh;
      z-index: calc(var(--dv-z-overlay) + 1);
      display: grid;
      place-items: center;
      background: var(--dv-surface-2);
      border-top: var(--dv-border-width-strong) solid var(--dv-border-control);
      color: var(--dv-text-muted);
    }
  `,
  template: `
    @if (stage() === 'keyboard') {
      <div class="keyboard" aria-hidden="true">Teclado do aparelho</div>
    }
  `,
})
class DemoDrawerOpen implements AfterViewInit {
  readonly kind = input<Kind>('short');
  readonly stage = input<Stage>('rest');
  private readonly sheet = inject(Sheet);

  ngAfterViewInit(): void {
    void this.sheet.open(DemoDrawerSheet, {
      label: this.kind() === 'form' ? 'Falar' : 'Ir para',
      data: { kind: this.kind() } satisfies DrawerData,
    });
    setTimeout(() => this.freeze(), 0);
  }

  /** Ajusta a folha já aberta: arrastável sempre; deslocada (estado "arrastando") ou acima do teclado, conforme a story. */
  private freeze(): void {
    const pane = document.querySelector<HTMLElement>('.cdk-overlay-pane.dv-sheet');
    const backdrop = document.querySelector<HTMLElement>('.dv-sheet-backdrop');
    if (pane === null) {
      return;
    }
    makeDraggable(pane, backdrop);
    if (this.stage() === 'drag') {
      pane.style.transform = 'translateY(22dvh)';
      if (backdrop !== null) {
        backdrop.style.opacity = '0.55';
      }
    }
    if (this.stage() === 'keyboard') {
      pane.style.marginBottom = '36dvh';
      pane.style.maxHeight = 'calc(100dvh - 36dvh - 4dvh)';
    }
  }
}

/** A distância (fração da altura) e a velocidade (px por ms) a partir das quais soltar a folha a fecha. */
const CLOSE_DISTANCE = 0.35;
const CLOSE_SPEED = 0.5;

/**
 * Protótipo do gesto: a folha acompanha o dedo ao arrastar pela alça ou pelo cabeçalho, e o fundo clareia na proporção.
 * Ao soltar, fecha se passou de {@link CLOSE_DISTANCE} da altura ou se foi solta rápido ({@link CLOSE_SPEED}); senão volta
 * ao lugar. Com movimento reduzido, não anima. Só existe nesta story: a implementação real entra na #129.
 */
function makeDraggable(pane: HTMLElement, backdrop: HTMLElement | null): void {
  const reduced =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let startY = 0;
  let base = 0;
  let last = { y: 0, t: 0, speed: 0 };
  let dragging = false;

  const place = (offset: number): void => {
    pane.style.transform = `translateY(${offset}px)`;
    if (backdrop !== null) {
      backdrop.style.opacity = String(1 - Math.min(1, offset / pane.offsetHeight) * 0.8);
    }
  };

  pane.addEventListener('pointerdown', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('.dv-sheet__close') !== null) {
      return;
    }
    if (target.closest('.handle, .dv-sheet__head') === null) {
      return;
    }
    dragging = true;
    startY = event.clientY;
    base = new DOMMatrix(getComputedStyle(pane).transform).m42;
    last = { y: event.clientY, t: event.timeStamp, speed: 0 };
    pane.style.animation = 'none'; // a animação de entrada, com preenchimento, brigaria com o dedo
    pane.style.transition = 'none';
    pane.style.touchAction = 'none';
    pane.setPointerCapture(event.pointerId);
  });

  pane.addEventListener('pointermove', (event) => {
    if (!dragging) {
      return;
    }
    const elapsed = event.timeStamp - last.t;
    if (elapsed > 0) {
      last = { y: event.clientY, t: event.timeStamp, speed: (event.clientY - last.y) / elapsed };
    }
    place(Math.max(0, base + event.clientY - startY));
  });

  const release = (event: PointerEvent): void => {
    if (!dragging) {
      return;
    }
    dragging = false;
    const offset = Math.max(0, base + event.clientY - startY);
    if (offset > pane.offsetHeight * CLOSE_DISTANCE || last.speed > CLOSE_SPEED) {
      pane.style.animation = ''; // devolve a saída animada da folha (ela parte de onde o dedo largou)
      pane.querySelector<HTMLElement>('.dv-sheet__close')?.click(); // fecha pelo caminho de sempre, com a saída animada
      return;
    }
    pane.style.transition = reduced
      ? 'none'
      : 'transform var(--dv-duration-base) var(--dv-ease-standard)';
    place(0);
    if (backdrop !== null) {
      backdrop.style.transition = reduced
        ? 'none'
        : 'opacity var(--dv-duration-base) var(--dv-ease-standard)';
      backdrop.style.opacity = '1';
    }
  };
  pane.addEventListener('pointerup', release);
  pane.addEventListener('pointercancel', release);
}

const meta: Meta = {
  title: 'Componentes/Estrutura/Folha drawer',
  parameters: { layout: 'fullscreen' },
};
export default meta;

const open = (kind: Kind, stage: Stage = 'rest'): string =>
  `<dv-demo-drawer-open kind="${kind}" stage="${stage}" />`;

/** Repouso no celular: a folha curta com a alça centrada no topo. */
export const RepousoCelular: StoryObj = {
  ...story([DemoDrawerOpen], open('short')),
  globals: CELULAR,
};

/** Repouso em tela larga: o diálogo de hoje, sem alça (a alça é só da folha do pé da tela). */
export const RepousoDesktop: StoryObj = {
  ...story([DemoDrawerOpen], open('short')),
  globals: DESKTOP,
};

/** Folha longa no celular: o corpo rola, o cabeçalho e o rodapé ficam presos e a alça segue à vista. */
export const LongaCelular: StoryObj = {
  ...story([DemoDrawerOpen], open('long')),
  globals: CELULAR,
};

/** Folha longa em tela larga: sem alça. */
export const LongaDesktop: StoryObj = {
  ...story([DemoDrawerOpen], open('long')),
  globals: DESKTOP,
};

/**
 * Arrastando no celular (folha longa, para ver o que sobra na tela): já abre deslocada, com o fundo mais claro. Arraste a
 * alça ou o cabeçalho: a folha segue o dedo e, ao soltar, fecha (passou de um terço da altura, ou foi solta rápido) ou volta.
 * O arrasto vale em todas as stories de celular; "Recarregar a story" reabre a folha.
 */
export const ArrastandoCelular: StoryObj = {
  ...story([DemoDrawerOpen], open('long', 'drag')),
  globals: CELULAR,
};

/** Teclado aberto no celular: a folha do formulário sobe, e o campo em foco e o botão principal ficam acima do teclado. */
export const TecladoAbertoCelular: StoryObj = {
  ...story([DemoDrawerOpen], open('form', 'keyboard')),
  globals: CELULAR,
};

/**
 * Movimento reduzido: o mesmo repouso do celular. Com `prefers-reduced-motion`, a folha aparece e some sem animar e o
 * arrasto segue o dedo sem a volta suave; o estado final é o desta story (rule 12).
 */
export const MovimentoReduzidoCelular: StoryObj = {
  ...story([DemoDrawerOpen], open('short')),
  globals: CELULAR,
};
