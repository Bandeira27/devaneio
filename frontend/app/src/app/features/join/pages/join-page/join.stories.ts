import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, filling, inOrder, screen, tapping } from '../../../../testing/screen';
import { DEMO_TABLE, demoServer, demoTable } from '../../../../testing/demo';

const meta: Meta = { title: 'Telas/Mesa/Entrar' };
export default meta;

const CODE = 'Ab-_9xYz1234ABcd';
const WITH_CODE = { url: `/entrar/${DEMO_TABLE}/${CODE}` };
const WITHOUT = { url: `/entrar/${DEMO_TABLE}` };
const READY = '.dv-stage';

const valid = demoServer(demoTable());
/** O link do anfitrião: a prévia confirma o nome da mesa e só falta dizer como quer ser chamado. */
export const LinkValido: StoryObj = screen(valid, WITH_CODE, '.dv-lede strong', DESKTOP);
export const LinkValidoCelular: StoryObj = screen(valid, WITH_CODE, '.dv-lede strong', CELULAR);

const noCode = demoServer(demoTable());
/** Sem o código no endereço: o campo "Código do convite" aparece ao lado do nome. */
export const SemCodigoNoLink: StoryObj = screen(noCode, WITHOUT, READY, DESKTOP);
export const SemCodigoNoLinkCelular: StoryObj = screen(noCode, WITHOUT, READY, CELULAR);

const expired = demoServer(demoTable(undefined, [], undefined, { preview: 'invalid' }));
/** O convite venceu ou está errado: o aviso aparece antes de qualquer tentativa. */
export const ConviteRecusado: StoryObj = screen(
  expired,
  WITH_CODE,
  '.dv-notice, dv-notice',
  DESKTOP,
);
export const ConviteRecusadoCelular: StoryObj = screen(
  expired,
  WITH_CODE,
  '.dv-notice, dv-notice',
  CELULAR,
);

const full = demoServer(
  demoTable(undefined, [], undefined, { joinError: 'Esta mesa já está cheia.' }),
);
const tryToJoin = inOrder(filling('input[autocomplete="nickname"]', 'Bia'), tapping('Entrar'));
/** A mesa não aceita mais ninguém: depois de preencher o nome e tocar em Entrar, o motivo aparece no formulário. */
export const MesaCheia: StoryObj = screen(full, WITH_CODE, READY, DESKTOP, tryToJoin);
export const MesaCheiaCelular: StoryObj = screen(full, WITH_CODE, READY, CELULAR, tryToJoin);

const noName = demoServer(demoTable());
/** Tocar em Entrar sem escrever o nome: o campo pede o nome. */
export const SemNome: StoryObj = screen(noName, WITH_CODE, READY, DESKTOP, tapping('Entrar'));
export const SemNomeCelular: StoryObj = screen(
  noName,
  WITH_CODE,
  READY,
  CELULAR,
  tapping('Entrar'),
);
