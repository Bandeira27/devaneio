import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, screen, tapping } from '../../../../testing/screen';
import { DEMO_TABLE, SEAT_PLAYER, demoServer, demoTable } from '../../../../testing/demo';

const meta: Meta = { title: 'Telas/Mesa/Conversa' };
export default meta;

const URL = { url: `/mesa/${DEMO_TABLE}`, seats: SEAT_PLAYER };
const READY = '.table__layout';
const server = demoServer(demoTable());

/** No celular a conversa abre como folha do pé, sem subir o teclado. */
export const AbertaCelular: StoryObj = screen(server, URL, READY, CELULAR, tapping('Conversa'));
/** Na tela larga é o cartão flutuante, não modal. */
export const AbertaDesktop: StoryObj = screen(server, URL, READY, DESKTOP, tapping('Conversa'));
