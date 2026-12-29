import type { Meta, StoryObj } from '@storybook/angular-vite';
import { REPORT_RULES, editorServer } from '../../../testing/demo-editor';
import { CELULAR, DESKTOP, NOTEBOOK, pressing, screen } from '../../../testing/screen';
import { CROWDED, EMPTY, VALE } from '../../../testing/workspace/campaign';

/**
 * O mapa (#171): uma vista do Mundo, com a mesma ficha ao lado. Use “Ligar” e clique em dois cartões
 * para ligá-los. É a tela de verdade, ligada a um servidor de mentira; nada é gravado.
 */
const meta: Meta = { title: 'Telas/Editor novo/Mapa' };
export default meta;

const READY = 'dv-editor-index';
const serve = (campaign: typeof VALE, writable = true) =>
  editorServer({
    fullCampaigns: { 'sombra-do-vale': campaign },
    report: REPORT_RULES,
    ...(writable
      ? {}
      : {
          editorCampaigns: [
            { id: 'sombra-do-vale', title: campaign.title, writable, version: 'v1' },
          ],
        }),
  });
const MAP = pressing('.views button:last-child');
const onMap = (campaign: typeof VALE, path: string, size = DESKTOP, writable = true): StoryObj =>
  screen(serve(campaign, writable), { url: `/c/sombra-do-vale/roteiro/${path}` }, READY, size, MAP);

/** Os locais, os caminhos e quem está em cada um; o escolhido abre a ficha ao lado. */
export const Locais: StoryObj = onMap(VALE, 'locais/0');
export const LocaisNotebook: StoryObj = onMap(VALE, 'locais/0', NOTEBOOK);
export const LocaisCelular: StoryObj = onMap(VALE, 'locais/0', CELULAR);

/** A trama: os marcos na ordem em que se abrem e, tracejados, os fatos que eles revelam. */
export const Trama: StoryObj = onMap(VALE, 'marcos/1');
export const TramaCelular: StoryObj = onMap(VALE, 'marcos/1', CELULAR);

/** Uma campanha com 40 NPCs: cada local mostra dois nomes e quantos faltam. */
export const CampanhaGrande: StoryObj = onMap(CROWDED, 'npcs/0');

/** Campanha nova: ainda não há o que mostrar. */
export const Vazio: StoryObj = onMap(EMPTY, 'marcos');

/** Campanha só para leitura: o mapa se vê, sem criar nem ligar. */
export const SoLeitura: StoryObj = onMap(VALE, 'locais/0', DESKTOP, false);
