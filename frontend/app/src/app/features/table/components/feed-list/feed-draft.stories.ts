import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { buildFeed, type FeedDraft } from '../../../../shared/game/feed';
import { DvButton } from '../../../../shared/ui/button/button';
import { HISTORY, event, events } from '../../../../testing/demo';
import { CELULAR, DESKTOP } from '../../../../testing/screen';
import { story } from '../../../../testing/story';
import { FeedList } from './feed-list';

const meta: Meta = { title: 'Telas/Mesa/Narração ao vivo' };
export default meta;

const PIECES = [
  'Zed aproveita a brecha e crava a lança no lobo, que tomba na ponte sem um som.',
  'Por um instante só se ouve o rio lá embaixo.',
  'A névoa começa a abrir, e do outro lado uma porta de pedra aparece entreaberta.',
];
const ITEMS = buildFeed(events().events, [], 3);

/** A história depois que o motor salvou o golpe: com a narração do mestre, ou só com o resumo do motor. */
const after = (narration: string | null) =>
  buildFeed(
    [
      ...HISTORY,
      event(5, 3, {
        kind: 'damage',
        text: 'Zed acerta o lobo: 6 de dano. O lobo cai.',
        prose: 'Zed crava a lança no lobo, que tomba.',
        narration,
        outcome: 'hit',
      }),
    ],
    [],
    3,
  );
const NARRATED = after(PIECES.join(' '));
const SUMMARY = after(null);
/** O tempo entre os pedaços na simulação: o de um modelo local lento. */
const PIECE_MS = 1800;

/** A história de sempre com a narração em escrita no fim. Sem `state`, a story reproduz a chegada dos pedaços. */
@Component({
  selector: 'dv-demo-draft',
  imports: [FeedList, DvButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
      padding: var(--dv-space-4);
    }
  `,
  template: `
    <div class="dv-page">
      @if (state() === null) {
        <button dvButton type="button" (click)="play()">Reproduzir</button>
      }
      <dv-feed-list [items]="items()" [loaded]="true" [draft]="ended() ? null : shown()" />
    </div>
  `,
})
class DemoDraft {
  readonly state = input<FeedDraft | null>(null);
  /** A história já com o evento novo: a narrada (acabou de escrever) ou a do resumo (interrompida). */
  readonly ending = input<'narrated' | 'summary' | null>(null);
  protected readonly ended = computed(() => this.ending() === 'narrated');
  protected readonly items = computed(() =>
    this.ending() === 'narrated' ? NARRATED : this.ending() === 'summary' ? SUMMARY : ITEMS,
  );
  private readonly count = signal(0);
  protected readonly shown = computed<FeedDraft>(
    () => this.state() ?? { pieces: PIECES.slice(0, this.count()), interrupted: false },
  );
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearInterval(this.timer));
  }

  protected play(): void {
    clearInterval(this.timer);
    this.count.set(0);
    this.timer = setInterval(() => {
      this.count.update((n) => n + 1);
      if (this.count() >= PIECES.length) {
        clearInterval(this.timer);
      }
    }, PIECE_MS);
  }
}

function draftStory(
  state: FeedDraft | null,
  globals: typeof DESKTOP,
  ending: 'narrated' | 'summary' | null = null,
): StoryObj {
  const attribute =
    state === null
      ? ''
      : ` [state]="{ pieces: ${JSON.stringify(state.pieces).replaceAll('"', "'")}, interrupted: ${state.interrupted} }"`;
  const base = story(
    [DemoDraft],
    `<dv-demo-draft${attribute}${ending === null ? '' : ` ending="${ending}"`} />`,
  );
  return { ...base, parameters: { ...base.parameters, layout: 'fullscreen' }, globals };
}

const waiting: FeedDraft = { pieces: [], interrupted: false };
/** O mestre começou e ainda não chegou texto: só o aviso, com o ponto pulsando. */
export const Comecando: StoryObj = draftStory(waiting, DESKTOP);
export const ComecandoCelular: StoryObj = draftStory(waiting, CELULAR);

const writing: FeedDraft = { pieces: PIECES.slice(0, 2), interrupted: false };
/** No meio da escrita: o texto já recebido e o aviso de que vem mais. */
export const Escrevendo: StoryObj = draftStory(writing, DESKTOP);
export const EscrevendoCelular: StoryObj = draftStory(writing, CELULAR);

const interrupted: FeedDraft = { pieces: PIECES.slice(0, 1), interrupted: true };
/** O mestre falhou ou a mesa mudou no meio: o texto parcial sai e vale o resumo do motor. */
export const Interrompida: StoryObj = draftStory(interrupted, DESKTOP, 'summary');
export const InterrompidaCelular: StoryObj = draftStory(interrupted, CELULAR, 'summary');

/** O motor salvou: o texto vira o evento de sempre, com a nota e o selo, sem o aviso. */
export const Terminada: StoryObj = draftStory(waiting, DESKTOP, 'narrated');
export const TerminadaCelular: StoryObj = draftStory(waiting, CELULAR, 'narrated');

/** A chegada dos pedaços, um a um: toque em "Reproduzir". */
export const AoVivo: StoryObj = draftStory(null, DESKTOP);
export const AoVivoCelular: StoryObj = draftStory(null, CELULAR);
