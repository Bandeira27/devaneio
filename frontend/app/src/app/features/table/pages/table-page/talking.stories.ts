import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, screen } from '../../../../testing/screen';
import {
  DEMO_TABLE,
  SEAT_PLAYER,
  WITH_AI,
  demoServer,
  demoTable,
  events,
  table,
} from '../../../../testing/demo';

const meta: Meta = { title: 'Telas/Mesa/Mestre pensando' };
export default meta;

const URL = { url: `/mesa/${DEMO_TABLE}`, seats: SEAT_PLAYER };
const READY = '.table__layout';

/** A mesa com o mestre de IA ligado e `speaking` (o jogador cujo texto livre ele lê) como o servidor o entrega. */
const reading = (speaking: string | null) =>
  demoServer(demoTable(table({ llm: WITH_AI }), [], events(12, undefined, { speaking })));

const others = reading('p3');
/** O Zed escreveu ao mestre e a IA ainda pensa: a Mira vê o nome dele, em nota discreta no fim da história. */
export const OutroJogadorFalando: StoryObj = screen(others, URL, READY, DESKTOP);
export const OutroJogadorFalandoCelular: StoryObj = screen(others, URL, READY, CELULAR);

const mine = reading('p2');
/** Quem escreveu o texto (a Mira) lê a própria espera, e não o próprio nome como se fosse de outro jogador. */
export const VoceFalando: StoryObj = screen(mine, URL, READY, DESKTOP);
export const VoceFalandoCelular: StoryObj = screen(mine, URL, READY, CELULAR);
