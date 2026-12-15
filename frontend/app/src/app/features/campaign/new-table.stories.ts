import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, filling, inOrder, screen, tapping } from '../../testing/screen';
import { catalogServer } from '../../testing/demo';

const meta: Meta = { title: 'Telas/Campanha/Criar mesa' };
export default meta;

const URL = { url: '/c/sombra-do-vale/nova-mesa' };
const READY = '.dv-stage';
const server = catalogServer();

/** O primeiro passo do anfitrião: só o nome dele, e o botão de criar. */
export const Formulario: StoryObj = screen(server, URL, READY, DESKTOP);
export const FormularioCelular: StoryObj = screen(server, URL, READY, CELULAR);

/** Tocar em Criar mesa sem escrever o nome: o campo pede o nome. */
export const SemNome: StoryObj = screen(server, URL, READY, DESKTOP, tapping('Criar mesa'));
export const SemNomeCelular: StoryObj = screen(server, URL, READY, CELULAR, tapping('Criar mesa'));

const needsAccount = { ...server, createError: 'sign_in' as const };
const tryToCreate = inOrder(
  filling('input[autocomplete="nickname"]', 'Lia'),
  tapping('Criar mesa'),
);
/** O servidor só cria mesa para quem tem conta: o aviso e o caminho para entrar numa conta. */
export const PedeConta: StoryObj = screen(needsAccount, URL, READY, DESKTOP, tryToCreate);
export const PedeContaCelular: StoryObj = screen(needsAccount, URL, READY, CELULAR, tryToCreate);

const refused = { ...server, createError: 'Este servidor não aceita mais mesas agora.' };
/** O servidor recusou por outro motivo: a mensagem dele no formulário, sem caminho extra. */
export const Recusada: StoryObj = screen(refused, URL, READY, DESKTOP, tryToCreate);
export const RecusadaCelular: StoryObj = screen(refused, URL, READY, CELULAR, tryToCreate);
