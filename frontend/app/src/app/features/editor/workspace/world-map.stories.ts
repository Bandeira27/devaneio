import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, NOTEBOOK } from '../../../testing/screen';
import { desk } from '../../../testing/workspace/frame';

/** Protótipo do mapa (#171, subtarefa #177): uma vista do Mundo, com a mesma ficha ao lado. O app ainda não o usa. */
const meta: Meta = { title: 'Telas/Editor novo/Mapa' };
export default meta;

/** Os locais, os caminhos e quem está em cada um; o escolhido abre a ficha ao lado. */
export const Locais: StoryObj = desk('view="mapa" open="location:vila"', DESKTOP);
export const LocaisNotebook: StoryObj = desk('view="mapa" open="location:vila"', NOTEBOOK);
export const LocaisCelular: StoryObj = desk('view="mapa" open="location:vila"', CELULAR);

/** A trama: os marcos na ordem em que se abrem e, tracejados, os fatos que eles revelam. */
export const Trama: StoryObj = desk('view="mapa" layer="trama" open="beat:forja-acesa"', DESKTOP);
export const TramaCelular: StoryObj = desk(
  'view="mapa" layer="trama" open="beat:forja-acesa"',
  CELULAR,
);

/** Uma campanha com 40 NPCs: cada local mostra três nomes e quantos faltam. */
export const CampanhaGrande: StoryObj = desk(
  'data="grande" view="mapa" open="location:cripta"',
  DESKTOP,
);

/** Campanha nova: a trama ainda não tem marcos. */
export const Vazio: StoryObj = desk('data="vazia" view="mapa" layer="trama"', DESKTOP);
export const VazioCelular: StoryObj = desk('data="vazia" view="mapa" layer="trama"', CELULAR);
