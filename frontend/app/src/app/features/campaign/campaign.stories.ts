import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, screen } from '../../testing/screen';
import { SEAT_PLAYER, authorServer, catalogServer } from '../../testing/demo';

const meta: Meta = { title: 'Telas/Campanha/Visão geral' };
export default meta;

const CAMPAIGN = 'sombra-do-vale';
const OVERVIEW = { url: `/c/${CAMPAIGN}` };
const READY = '.overview';
const catalog = catalogServer();

/** Ninguém jogou esta campanha neste aparelho: o único caminho é "Criar uma mesa". */
export const SemMesa: StoryObj = screen(catalog, OVERVIEW, READY, DESKTOP);
export const SemMesaCelular: StoryObj = screen(catalog, OVERVIEW, READY, CELULAR);

const played = { ...OVERVIEW, seats: SEAT_PLAYER };
/** Já há uma mesa guardada: "Continuar a mesa" e o papel que você tem nela. */
export const ComMesa: StoryObj = screen(catalog, played, READY, DESKTOP);
export const ComMesaCelular: StoryObj = screen(catalog, played, READY, CELULAR);

const onlyServer = authorServer();
/** No computador do servidor: a campanha tem mesas que este navegador ainda não consegue abrir. */
export const SoNoServidor: StoryObj = screen(onlyServer, OVERVIEW, READY, DESKTOP);
export const SoNoServidorCelular: StoryObj = screen(onlyServer, OVERVIEW, READY, CELULAR);

const loading = { ...catalog, mode: 'loading' as const };
/** Abrindo a campanha: a chave de abertura até o servidor responder. */
export const Carregando: StoryObj = screen(loading, OVERVIEW, 'main', DESKTOP);
export const CarregandoCelular: StoryObj = screen(loading, OVERVIEW, 'main', CELULAR);
