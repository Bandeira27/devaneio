import { booleanAttribute, ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { DvBadge } from '../badge/badge';
import { DvButton } from '../button/button';
import { DvPips } from '../pips/pips';
import { story } from '../../../testing/story';
import { DvFallScene } from './fall-scene';

/** Os tokens de movimento reduzido (tokens.css, `prefers-reduced-motion`), para ver o estado final sem mexer no sistema. */
const REDUCED = [
  '--dv-duration-instant',
  '--dv-duration-fast',
  '--dv-duration-base',
  '--dv-duration-slow',
  '--dv-duration-narrative',
  '--dv-duration-pending',
  '--dv-duration-dice',
  '--dv-duration-fall',
  '--dv-duration-key',
]
  .map((name) => `${name}: 1ms`)
  .concat(['--dv-stagger: 0ms', '--dv-iterations-pending: 1', '--dv-motion-distance: 0'])
  .join('; ');

interface Member {
  name: string;
  hp: number;
  max: number;
  you?: boolean;
}

/**
 * A mesa de mentira onde as cenas de queda são vistas (só para as stories): a situação presa no topo, o grupo ao
 * lado (ou acima, no celular), a coluna da história, onde a cena fica por cima, e a barra de ações embaixo. A linha de
 * quem está a 0 de vida é a prevista na #97: cinza (`--dv-text-muted`) com o pulso `dv-pulse` depois que a cena sai.
 */
@Component({
  selector: 'dv-fall-stage',
  imports: [DvBadge, DvButton, DvPips],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.style]': 'reduced() ? reducedVars : null' },
  template: `
    <div class="stage">
      <header class="stage__top dv-card">
        <strong class="dv-section">A ponte de pedra</strong>
        <span class="dv-note">Turno 3 · agora</span>
      </header>
      <div class="stage__body">
        <ul class="stage__party" aria-label="Grupo">
          @for (member of members(); track member.name) {
            <li
              class="stage__row"
              [class.stage__row--down]="member.hp <= 0"
              [style.--row-delay]="settle()"
            >
              <span class="stage__name">{{ member.name }}</span>
              <dv-pips [value]="member.hp" [max]="member.max" />
              @if (member.you) {
                <dv-badge>você</dv-badge>
              }
              @if (member.hp <= 0) {
                <dv-badge tone="danger" icon="danger">fora de combate</dv-badge>
              }
            </li>
          }
        </ul>
        <!-- A camada da cena cobre a coluna visível (o que sobra entre a situação e as ações), não o texto que rola dentro dela. -->
        <section class="stage__story dv-card dv-card--page" aria-label="História">
          <div class="stage__scroll">
            @for (line of lines(); track $index) {
              <p class="stage__line" [class.stage__line--ink]="reveal()" [style.--i]="$index">
                {{ line }}
              </p>
            }
          </div>
          <ng-content />
        </section>
      </div>
      <footer class="stage__dock dv-card">
        <button dvButton="primary" type="button">Agir</button>
        <button dvButton type="button">Falar</button>
      </footer>
    </div>
  `,
  styles: `
    /*
     * A mesa ocupa a janela inteira (a situação no topo, as ações embaixo): é assim que o celular a vê. O piso de altura
     * é o de um celular: o Storybook encolhe a janela da story à altura do painel, e sem ele a coluna da história some
     * e a cena cai por cima do texto.
     */
    :host {
      display: block;
      height: 100dvh;
      min-height: 40rem;
    }
    .stage {
      container-type: inline-size;
      box-sizing: border-box;
      display: grid;
      grid-template-rows: auto minmax(0, 1fr) auto;
      gap: var(--dv-space-3);
      height: 100%;
      padding: var(--dv-space-3);
    }
    .stage__top {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--dv-space-2);
    }
    .stage__body {
      display: grid;
      grid-template-rows: auto minmax(0, 1fr);
      gap: var(--dv-space-3);
      min-height: 0;
    }
    /* Estreito: o grupo vira uma faixa compacta, para a coluna da história ficar à vista. */
    .stage__party {
      display: flex;
      flex-wrap: wrap;
      gap: var(--dv-space-1) var(--dv-space-4);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .stage__row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--dv-space-1) var(--dv-space-2);
    }
    .stage__name {
      font-family: var(--dv-font-pixel);
      font-size: var(--dv-text-narration);
    }
    /* Depois da cena: a linha fica cinza e pulsa enquanto a pessoa estiver a 0. */
    .stage__row--down {
      animation:
        stage-mute var(--dv-duration-base) var(--dv-ease-standard) var(--row-delay) both,
        dv-pulse var(--dv-duration-pending) var(--dv-ease-standard) var(--row-delay)
          var(--dv-iterations-pending);
    }
    .stage__story {
      position: relative;
      display: grid;
      min-height: 0;
      overflow: hidden;
    }
    /* O feed rola até o fim: o evento novo fica embaixo da coluna, e a camada da cena cai por cima do que já foi lido. */
    .stage__scroll {
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      min-height: 0;
      overflow: auto;
    }
    .stage__line--ink {
      animation: stage-ink var(--dv-duration-narrative) var(--dv-ease-decelerate)
        calc(var(--i) * var(--dv-reveal-step)) both;
    }
    .stage__dock {
      display: flex;
      gap: var(--dv-space-3);
    }
    @container (min-width: 40rem) {
      .stage__body {
        grid-template-columns: 16rem minmax(0, 1fr);
        grid-template-rows: minmax(0, 1fr);
        align-items: start;
      }
      .stage__party {
        display: grid;
        gap: var(--dv-space-2);
      }
      .stage__story {
        height: 100%;
      }
    }
    @keyframes stage-mute {
      to {
        color: var(--dv-text-muted);
      }
    }
    @keyframes stage-ink {
      from {
        opacity: 0;
      }
      to {
        opacity: 1;
      }
    }
  `,
})
class FallStage {
  readonly members = input<readonly Member[]>([]);
  readonly lines = input<readonly string[]>([]);
  /** O texto do evento entra um passo da fila por vez (a revelação da #91). */
  readonly reveal = input(false, { transform: booleanAttribute });
  /** Movimento reduzido: os tokens de duração caem a 1 ms, como com `prefers-reduced-motion`. */
  readonly reduced = input(false, { transform: booleanAttribute });
  /** Quando a linha de quem caiu muda (uma duração CSS): depois que a cena sai. */
  readonly settle = input('0ms');
  protected readonly reducedVars = REDUCED;
}

const meta: Meta = { title: 'Cenas e animações/Queda e morte' };
export default meta;

const IMPORTS = [DvFallScene, FallStage];
const GRUPO = `[{ name: 'Mira', hp: 7, max: 10, you: true }, { name: 'Zed', hp: 5, max: 10 }, { name: 'Ana', hp: 8, max: 10 }]`;
const MIRA_CAIDA = `[{ name: 'Mira', hp: 0, max: 10, you: true }, { name: 'Zed', hp: 5, max: 10 }, { name: 'Ana', hp: 8, max: 10 }]`;
const TODOS_CAIDOS = `[{ name: 'Mira', hp: 0, max: 10, you: true }, { name: 'Zed', hp: 0, max: 10 }, { name: 'Ana', hp: 0, max: 10 }]`;
const FALA = `['O lobo salta da ponte e fecha a mandíbula no braço de Mira.', 'Ela cai de joelhos e o escudo rola pelas pedras.']`;
/** Depois de a cena sair (a vela apagando, 3 passos de leitura e a saída), a linha do grupo muda. */
const DEPOIS_DA_CENA = `calc(var(--dv-duration-fall) + 3 * var(--dv-reveal-step) + var(--dv-duration-fast))`;

const DESKTOP = { viewport: { value: 'desktop', isRotated: false } };
const CELULAR = { viewport: { value: 'celular', isRotated: false } };

/** A mesa de mentira ocupa a janela toda, então a story não leva a margem do Storybook (`layout: fullscreen`). */
function viewport(globals: typeof DESKTOP, imports: typeof IMPORTS, template: string): StoryObj {
  const base = story(imports, template);
  return { ...base, parameters: { ...base.parameters, layout: 'fullscreen' }, globals };
}
const desktop = (imports: typeof IMPORTS, template: string) => viewport(DESKTOP, imports, template);
const celular = (imports: typeof IMPORTS, template: string) => viewport(CELULAR, imports, template);

const ANTES = `<dv-fall-stage [members]="${GRUPO}" [lines]="${FALA}" />`;
export const Antes: StoryObj = desktop(IMPORTS, ANTES);
export const AntesCelular: StoryObj = celular(IMPORTS, ANTES);

const VELA = `<dv-fall-stage [members]="${MIRA_CAIDA}" [lines]="${FALA}" settle="${DEPOIS_DA_CENA}">
  <dv-fall-scene kind="down" [names]="['Mira']" animate leaves />
</dv-fall-stage>`;
export const VelaApagando: StoryObj = desktop(IMPORTS, VELA);
export const VelaApagandoCelular: StoryObj = celular(IMPORTS, VELA);

const QUEDA = `<dv-fall-stage [members]="${GRUPO}" [lines]="['O Irmão Vael recua, a lâmina de Zed na garganta.']">
  <dv-fall-scene kind="dead" [names]="['Irmão Vael']" animate />
</dv-fall-stage>`;
export const CaveiraCaindo: StoryObj = desktop(IMPORTS, QUEDA);
export const CaveiraCaindoCelular: StoryObj = celular(IMPORTS, QUEDA);

const POUSADA = `<dv-fall-stage [members]="${GRUPO}" [lines]="['O Irmão Vael recua, a lâmina de Zed na garganta.']">
  <dv-fall-scene kind="dead" [names]="['Irmão Vael']" />
</dv-fall-stage>`;
export const CaveiraPousada: StoryObj = desktop(IMPORTS, POUSADA);
export const CaveiraPousadaCelular: StoryObj = celular(IMPORTS, POUSADA);

const REDUZIDO = `<dv-fall-stage reduced [members]="${MIRA_CAIDA}" [lines]="${FALA}">
  <dv-fall-scene kind="down" [names]="['Mira']" animate />
</dv-fall-stage>`;
export const MovimentoReduzido: StoryObj = desktop(IMPORTS, REDUZIDO);
export const MovimentoReduzidoCelular: StoryObj = celular(IMPORTS, REDUZIDO);

const TRES = `<dv-fall-stage [members]="${TODOS_CAIDOS}" [lines]="['A ponte cede. Ninguém do grupo se levanta.']">
  <dv-fall-scene kind="dead" [names]="['Mira', 'Zed', 'Ana']" animate />
</dv-fall-stage>`;
export const TresQuedasNaMesmaRodada: StoryObj = desktop(IMPORTS, TRES);
export const TresQuedasNaMesmaRodadaCelular: StoryObj = celular(IMPORTS, TRES);

const REVELACAO = `<dv-fall-stage reveal [members]="${GRUPO}"
  [lines]="['O Irmão Vael ergue o cajado e a ponte range.', 'Zed responde com um golpe curto, sem pensar.', 'O Irmão Vael cai de costas, e o cajado rola para o rio.']">
  <dv-fall-scene kind="dead" [names]="['Irmão Vael']" animate delay="calc(3 * var(--dv-reveal-step))" />
</dv-fall-stage>`;
export const ComARevelacaoDoFeed: StoryObj = desktop(IMPORTS, REVELACAO);
export const ComARevelacaoDoFeedCelular: StoryObj = celular(IMPORTS, REVELACAO);
