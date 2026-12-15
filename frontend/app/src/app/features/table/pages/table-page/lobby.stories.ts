import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, screen } from '../../../../testing/screen';
import {
  DEMO_TABLE,
  seatHost,
  SEAT_PLAYER,
  demoServer,
  demoTable,
  lobbyTable,
} from '../../../../testing/demo';

const meta: Meta = { title: 'Telas/Mesa/Lobby' };
export default meta;

const READY = '.dv-stage';
const URL = `/mesa/${DEMO_TABLE}`;
const host = { url: URL, seats: seatHost() };
const player = { url: URL, seats: SEAT_PLAYER };
const server = (view: ReturnType<typeof lobbyTable>) => demoServer(demoTable(view));

const waiting = server(lobbyTable('host', {}, []));
/** A anfitriã acabou de abrir a mesa: ninguém entrou, o convite está pronto e "Iniciar campanha" espera o primeiro personagem. */
export const AnfitriaSozinha: StoryObj = screen(waiting, host, READY, DESKTOP);
export const AnfitriaSozinhaCelular: StoryObj = screen(waiting, host, READY, CELULAR);

const some = server(lobbyTable('host', { mira: true }, ['mira', 'zed']));
/** Entraram dois, um já tem personagem e o outro ainda não: o botão de iniciar já libera. */
export const AnfitriaComPoucos: StoryObj = screen(some, host, READY, DESKTOP);
export const AnfitriaComPoucosCelular: StoryObj = screen(some, host, READY, CELULAR);

const everyone = server(lobbyTable('host', { mira: true, zed: true, ana: true }));
/** O grupo todo entrou com personagem: é só iniciar. */
export const AnfitriaComTodos: StoryObj = screen(everyone, host, READY, DESKTOP);
export const AnfitriaComTodosCelular: StoryObj = screen(everyone, host, READY, CELULAR);

const noCharacter = server(lobbyTable('mira', { zed: true }, ['mira', 'zed']));
/** Quem foi convidado e ainda não criou o personagem: o app leva direto à criação (passo "Personagem") antes da sala. */
export const JogadorCriaPersonagem: StoryObj = screen(noCharacter, player, READY, DESKTOP);
export const JogadorCriaPersonagemCelular: StoryObj = screen(noCharacter, player, READY, CELULAR);

const ready = server(lobbyTable('mira', { mira: true, zed: true, ana: true }));
/** O jogador já tem personagem e só espera o anfitrião iniciar a campanha. */
export const JogadorEsperando: StoryObj = screen(ready, player, READY, DESKTOP);
export const JogadorEsperandoCelular: StoryObj = screen(ready, player, READY, CELULAR);

const noInvite = server(lobbyTable('host', { mira: true }, ['mira']));
/** O código do convite não está neste aparelho: o aviso no lugar do link. */
export const AnfitriaSemConvite: StoryObj = screen(
  noInvite,
  { url: URL, seats: seatHost(null) },
  READY,
  DESKTOP,
);
