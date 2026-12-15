import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, screen } from '../../../../testing/screen';
import {
  BOOK_EMPTY,
  BOOK_GROUP,
  DEMO_TABLE,
  HOST_CAMPAIGN,
  HOST_STATE,
  SEAT_PLAYER,
  demoServer,
  demoTable,
  seatHost,
  table,
} from '../../../../testing/demo';

const meta: Meta = { title: 'Telas/Mesa/Livro' };
export default meta;

const URL = `/mesa/${DEMO_TABLE}/livro`;
const READY = 'dv-book-panel';
const player = { url: URL, seats: SEAT_PLAYER };
const host = { url: URL, seats: seatHost() };

const group = demoServer(demoTable(table(), [], undefined, { book: BOOK_GROUP }));
/** O Livro do grupo: só o que já conheceu (locais, NPCs, marcos, fatos) e a crônica, com busca e abas. */
export const Grupo: StoryObj = screen(group, player, READY, DESKTOP);
export const GrupoCelular: StoryObj = screen(group, player, READY, CELULAR);

const fresh = demoServer(demoTable(table(), [], undefined, { book: BOOK_EMPTY }));
/** Um grupo que acabou de chegar: as abas dizem que ainda não conheceram ninguém, sem insinuar o que falta. */
export const GrupoRecemChegado: StoryObj = screen(fresh, player, READY, DESKTOP);
export const GrupoRecemChegadoCelular: StoryObj = screen(fresh, player, READY, CELULAR);

const hostView = demoServer(
  demoTable(table({ role: 'host', you: 'p1', state: HOST_STATE }), [], undefined, {
    campaign: HOST_CAMPAIGN,
    book: BOOK_GROUP,
  }),
);
/** O Livro da anfitriã: a campanha toda, com facções e as notas privadas (cuidado se a tela estiver à vista do grupo). */
export const Anfitria: StoryObj = screen(hostView, host, READY, DESKTOP);
export const AnfitriaCelular: StoryObj = screen(hostView, host, READY, CELULAR);

const loading = { ...group, mode: 'loading' as const };
/** Abrindo o Livro: a chave de abertura até o servidor responder. */
export const Carregando: StoryObj = screen(loading, player, 'main', DESKTOP);
export const CarregandoCelular: StoryObj = screen(loading, player, 'main', CELULAR);

const down = { ...group, mode: 'down' as const };
/** O servidor não respondeu: a mensagem, "Tentar de novo" e a volta ao início. */
export const Falhou: StoryObj = screen(down, player, '.dv-page', DESKTOP);
export const FalhouCelular: StoryObj = screen(down, player, '.dv-page', CELULAR);
