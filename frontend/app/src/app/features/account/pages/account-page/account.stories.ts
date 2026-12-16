import type { Meta, StoryObj } from '@storybook/angular-vite';
import {
  CELULAR,
  DESKTOP,
  filling,
  inOrder,
  pressing,
  screen,
  tapping,
} from '../../../../testing/screen';
import { SEAT_PLAYER } from '../../../../testing/demo';
import { ACCOUNT_FULL, ACCOUNT_NEW, accountServer } from '../../../../testing/demo-account';

const meta: Meta = { title: 'Telas/Conta/Conta' };
export default meta;

const URL = { url: '/conta' };
const FORM = 'form[aria-labelledby="titulo-conta"]';
const anonymous = accountServer({ state: 'anonymous' });

/** Sem sessão: só o login, com "Esqueci a senha" junto da senha e o texto para criar conta embaixo. */
export const Entrar: StoryObj = screen(anonymous, URL, FORM, DESKTOP);
export const EntrarCelular: StoryObj = screen(anonymous, URL, FORM, CELULAR);

/** Criar conta: a mesma tela com outro formulário (usuário, nome para mostrar e senha, com as dicas de cada campo). */
export const CriarConta: StoryObj = screen(anonymous, URL, FORM, DESKTOP, tapping('Criar conta'));
export const CriarContaCelular: StoryObj = screen(
  anonymous,
  URL,
  FORM,
  CELULAR,
  tapping('Criar conta'),
);

/** "Esqueci a senha": o código de recuperação, a senha nova e o caminho de volta. */
export const Recuperar: StoryObj = screen(
  anonymous,
  URL,
  FORM,
  DESKTOP,
  tapping('Esqueci a senha'),
);
export const RecuperarCelular: StoryObj = screen(
  anonymous,
  URL,
  FORM,
  CELULAR,
  tapping('Esqueci a senha'),
);

/** Enviar o formulário vazio: cada campo diz o que falta. */
export const CamposVazios: StoryObj = screen(
  anonymous,
  URL,
  FORM,
  DESKTOP,
  pressing('button[type="submit"]'),
);
export const CamposVaziosCelular: StoryObj = screen(
  anonymous,
  URL,
  FORM,
  CELULAR,
  pressing('button[type="submit"]'),
);

const refusing = accountServer({ state: 'anonymous', refuse: 'Usuário ou senha incorretos.' });
const wrongPassword = inOrder(
  filling('input[autocomplete="username"]', 'lia'),
  filling('input[autocomplete="current-password"]', 'senha-errada'),
  pressing('button[type="submit"]'),
);
/** O servidor recusou a senha: a mensagem dele no formulário. */
export const SenhaRecusada: StoryObj = screen(refusing, URL, FORM, DESKTOP, wrongPassword);
export const SenhaRecusadaCelular: StoryObj = screen(refusing, URL, FORM, CELULAR, wrongPassword);

const loading = accountServer({ state: 'loading' });
/** Conferindo a conta: o servidor ainda não respondeu "quem é você?". */
export const Conferindo: StoryObj = screen(loading, URL, '.dv-lede', DESKTOP);
export const ConferindoCelular: StoryObj = screen(loading, URL, '.dv-lede', CELULAR);

const insecure = accountServer({ state: 'insecure' });
/** Endereço sem HTTPS: o servidor não aceita senha nele, e o jogo segue como convidado. */
export const EnderecoInseguro: StoryObj = screen(insecure, URL, '.dv-lede', DESKTOP);
export const EnderecoInseguroCelular: StoryObj = screen(insecure, URL, '.dv-lede', CELULAR);

const unavailable = accountServer({ state: 'unavailable' });
/** Um servidor sem contas: só o jogo como convidado. */
export const SemContas: StoryObj = screen(unavailable, URL, '.dv-lede', DESKTOP);
export const SemContasCelular: StoryObj = screen(unavailable, URL, '.dv-lede', CELULAR);

const down = accountServer({ state: 'down' });
/** O servidor não respondeu: o erro e o botão para tentar de novo. */
export const Falhou: StoryObj = screen(down, URL, '.dv-lede', DESKTOP);
export const FalhouCelular: StoryObj = screen(down, URL, '.dv-lede', CELULAR);

// Conta aberta
const SIGNED = '#titulo-perfil';
const full = accountServer(ACCOUNT_FULL);
/** Logada: `/conta` vai ao perfil, a primeira seção; a barra lateral lista as outras e o cabeçalho tem o menu da conta. */
export const Conectada: StoryObj = screen(full, URL, SIGNED, DESKTOP);
export const ConectadaCelular: StoryObj = screen(full, URL, SIGNED, CELULAR);

const fresh = accountServer(ACCOUNT_NEW);
/** Conta recém-criada: cada lista vazia explica o que vai aparecer ali. */
export const ContaNova: StoryObj = screen(fresh, URL, SIGNED, DESKTOP);
export const ContaNovaCelular: StoryObj = screen(fresh, URL, SIGNED, CELULAR);

const withGuest = { url: '/conta', seats: SEAT_PLAYER };
/** Logada, com mesas abertas só por link de convidado: o convite para guardá-las na conta. */
export const MesasDeConvidado: StoryObj = screen(full, withGuest, SIGNED, DESKTOP);
export const MesasDeConvidadoCelular: StoryObj = screen(full, withGuest, SIGNED, CELULAR);

const issuing = accountServer({
  ...ACCOUNT_NEW,
  state: 'anonymous',
  recoveryCode: 'K7QM-2PXD-9TWA-H4ZE',
});
const signUp = inOrder(
  tapping('Criar conta'),
  filling('input[autocomplete="username"]', 'lia'),
  filling('input[autocomplete="nickname"]', 'Lia'),
  filling('input[autocomplete="new-password"]', 'uma-senha-longa'),
  pressing('button[type="submit"]'),
);
/** Acabou de criar a conta: o código de recuperação aparece uma vez, até a pessoa dizer que o guardou. */
export const CodigoDeRecuperacao: StoryObj = screen(issuing, URL, FORM, DESKTOP, signUp);
export const CodigoDeRecuperacaoCelular: StoryObj = screen(issuing, URL, FORM, CELULAR, signUp);

// Seções da conta (a barra lateral e o menu do cabeçalho levam a cada uma)
const section = (name: string) => ({ url: `/conta/${name}` });
const TITLE = '#titulo-conta';
/** Minhas mesas: as mesas da conta e as de convidado que podem passar para ela. */
export const MinhasMesas: StoryObj = screen(full, section('mesas'), TITLE, DESKTOP);
export const MinhasMesasCelular: StoryObj = screen(full, section('mesas'), TITLE, CELULAR);
/** Amigos: o pedido por usuário, os pedidos recebidos e a lista. */
export const Amigos: StoryObj = screen(full, section('amigos'), TITLE, DESKTOP);
export const AmigosCelular: StoryObj = screen(full, section('amigos'), TITLE, CELULAR);
/** Convites: os convites diretos para mesas. */
export const Convites: StoryObj = screen(full, section('convites'), TITLE, DESKTOP);
export const ConvitesCelular: StoryObj = screen(full, section('convites'), TITLE, CELULAR);
/** Meus personagens: as cópias guardadas. */
export const Personagens: StoryObj = screen(full, section('personagens'), TITLE, DESKTOP);
export const PersonagensCelular: StoryObj = screen(full, section('personagens'), TITLE, CELULAR);
