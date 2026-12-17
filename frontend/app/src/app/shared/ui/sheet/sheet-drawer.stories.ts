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
    .handle {
      display: block;
      width: calc(var(--dv-pixel) * 24);
      height: calc(var(--dv-pixel) * 4);
      margin: 0 auto var(--dv-space-3);
      background: var(--dv-border-control);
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

/** Abre a folha de exemplo e, conforme o estado, congela o arrasto ou reserva o espaço do teclado. */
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

  /** Congela o estado na folha já aberta: arrastada para baixo (fundo mais claro) ou acima do teclado. */
  private freeze(): void {
    const pane = document.querySelector<HTMLElement>('.cdk-overlay-pane.dv-sheet');
    const backdrop = document.querySelector<HTMLElement>('.dv-sheet-backdrop');
    if (pane === null) {
      return;
    }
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

/** Arrastando no celular (folha longa, para ver o que sobra na tela): a folha desce com o dedo e o fundo clareia na proporção (estado congelado). */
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
