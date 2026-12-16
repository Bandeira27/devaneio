import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, screen } from '../../../../testing/screen';
import {
  DEMO_TABLE,
  SEAT_PLAYER,
  demoServer,
  demoTable,
  endedTable,
  seatHost,
  type Ending,
} from '../../../../testing/demo';

const meta: Meta = { title: 'Telas/Mesa/Desfecho' };
export default meta;

const URL = `/mesa/${DEMO_TABLE}`;
const READY = 'dv-outcome-card section';

const server = (ending: Ending, you: 'host' | 'mira', marks = true) =>
  demoServer(demoTable(endedTable(ending, you, marks)));
const asPlayer = { url: URL, seats: SEAT_PLAYER };
const asHost = { url: URL, seats: seatHost() };

const won = server('won', 'mira');
/**
 * O grupo venceu: o cartão fecha a partida com turnos, marcos e tempo; quem joga só vê o Livro e a volta às mesas. No celular
 * a página abre com o cartão à vista (o feed não rola ao fim numa mesa terminada, #106).
 */
export const VitoriaJogador: StoryObj = screen(won, asPlayer, READY, DESKTOP);
export const VitoriaJogadorCelular: StoryObj = screen(won, asPlayer, READY, CELULAR);

const wonHost = server('won', 'host');
/** A mesma vitória na visão da anfitriã: ganha o "Jogar de novo", que abre uma mesa nova da mesma campanha. */
export const VitoriaAnfitria: StoryObj = screen(wonHost, asHost, READY, DESKTOP);
export const VitoriaAnfitriaCelular: StoryObj = screen(wonHost, asHost, READY, CELULAR);

const lost = server('lost', 'mira');
/** Todos caíram: o cartão de derrota, com o grupo a 0 de vida na lateral. */
export const Derrota: StoryObj = screen(lost, asPlayer, READY, DESKTOP);
export const DerrotaCelular: StoryObj = screen(lost, asPlayer, READY, CELULAR);

const lostHost = server('lost', 'host');
/** A derrota na visão da anfitriã, com "Jogar de novo". */
export const DerrotaAnfitria: StoryObj = screen(lostHost, asHost, READY, DESKTOP);
export const DerrotaAnfitriaCelular: StoryObj = screen(lostHost, asHost, READY, CELULAR);

const ended = server('ended', 'mira');
/** O anfitrião encerrou a partida antes do fim: nem vitória nem derrota. */
export const Encerrada: StoryObj = screen(ended, asPlayer, READY, DESKTOP);
export const EncerradaCelular: StoryObj = screen(ended, asPlayer, READY, CELULAR);

const noMarks = server('won', 'mira', false);
/** Uma campanha sem marcos: a linha "Marcos concluídos" some e sobram turnos e tempo. */
export const SemMarcos: StoryObj = screen(noMarks, asPlayer, READY, DESKTOP);
export const SemMarcosCelular: StoryObj = screen(noMarks, asPlayer, READY, CELULAR);
