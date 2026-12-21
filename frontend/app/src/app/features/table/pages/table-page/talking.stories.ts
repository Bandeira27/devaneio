import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, screen } from '../../../../testing/screen';
import {
  DEMO_TABLE,
  SEAT_PLAYER,
  WITH_AI,
  demoServer,
  demoTable,
  table,
} from '../../../../testing/demo';

const meta: Meta = { title: 'Telas/Mesa/Mestre pensando' };
export default meta;

const URL = { url: `/mesa/${DEMO_TABLE}`, seats: SEAT_PLAYER };
const READY = '.table__layout';

/**
 * O protótipo do aviso: uma linha `.dv-note`, só texto, no fim da história (depois do feed). O app ainda não
 * a desenha, então a story a coloca na tela de verdade; é só dado e marcação de protótipo, o código do app não muda.
 * Com `role="status"`, o leitor de tela anuncia o texto quando ele entra e quando muda.
 */
function saying(text: string): (canvas: HTMLElement) => Promise<void> {
  return async (canvas) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const feed = canvas.querySelector<HTMLElement>('.table__feed dv-feed-list');
      if (feed) {
        const line = document.createElement('p');
        line.className = 'dv-note dv-enter';
        line.setAttribute('role', 'status');
        line.textContent = text;
        feed.after(line);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('A história não apareceu.');
  };
}

const withAi = demoServer(demoTable(table({ llm: WITH_AI })));

/** O Zed escreveu ao mestre e a IA ainda pensa: todos veem o nome dele, em nota discreta no fim da história. */
export const OutroJogadorFalando: StoryObj = screen(
  withAi,
  URL,
  READY,
  DESKTOP,
  saying('Zed está falando com o mestre…'),
);
export const OutroJogadorFalandoCelular: StoryObj = screen(
  withAi,
  URL,
  READY,
  CELULAR,
  saying('Zed está falando com o mestre…'),
);

/** Dois textos livres na mesma espera: os nomes entram na mesma linha, sem empilhar avisos. */
export const DoisFalando: StoryObj = screen(
  withAi,
  URL,
  READY,
  DESKTOP,
  saying('Zed e Ana estão falando com o mestre…'),
);
export const DoisFalandoCelular: StoryObj = screen(
  withAi,
  URL,
  READY,
  CELULAR,
  saying('Zed e Ana estão falando com o mestre…'),
);

/** Quem escreveu o texto vê a própria espera, e não o nome dele como se fosse de outro jogador. */
export const VoceFalando: StoryObj = screen(
  withAi,
  URL,
  READY,
  DESKTOP,
  saying('O mestre está lendo o que você escreveu…'),
);
export const VoceFalandoCelular: StoryObj = screen(
  withAi,
  URL,
  READY,
  CELULAR,
  saying('O mestre está lendo o que você escreveu…'),
);
