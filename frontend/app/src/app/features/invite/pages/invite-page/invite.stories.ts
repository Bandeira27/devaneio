import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, screen } from '../../../../testing/screen';
import { DEMO_TABLE, demoServer, demoTable, seatHost } from '../../../../testing/demo';

const meta: Meta = { title: 'Telas/Mesa/Convite' };
export default meta;

const URL = `/mesa/${DEMO_TABLE}/convite`;
const READY = '.dv-page';
const server = demoServer(demoTable());

/** O link pronto para copiar. Aqui o endereço é o deste aparelho, então o aviso de endereço local aparece junto. */
export const LinkPronto: StoryObj = screen(server, { url: URL, seats: seatHost() }, READY, DESKTOP);
export const LinkProntoCelular: StoryObj = screen(
  server,
  { url: URL, seats: seatHost() },
  READY,
  CELULAR,
);
