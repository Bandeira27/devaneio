import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, screen } from '../../../../testing/screen';
import { CATALOG, SEAT_PLAYER, catalogServer } from '../../../../testing/demo';

const meta: Meta = { title: 'Telas/Início/Campanhas' };
export default meta;

const READY = '.home';
const first = { url: '/' };
const returning = { url: '/', seats: SEAT_PLAYER };

const catalog = catalogServer();
/** Primeira visita: as campanhas do servidor e o campo para colar um convite, sem nada guardado neste aparelho. */
export const PrimeiraVisita: StoryObj = screen(catalog, first, '.cards', DESKTOP);
export const PrimeiraVisitaCelular: StoryObj = screen(catalog, first, '.cards', CELULAR);

/** Quem já jogou aqui: "Continuar de onde parou" no topo e a contagem de mesas no card da campanha. */
export const VoltandoAJogar: StoryObj = screen(catalog, returning, '.home__resume', DESKTOP);
export const VoltandoAJogarCelular: StoryObj = screen(catalog, returning, '.home__resume', CELULAR);

const author = catalogServer(CATALOG, true);
/** No computador de quem hospeda o servidor: o card "Nova campanha" e o atalho para configurar o mestre de IA. */
export const ComEditor: StoryObj = screen(author, returning, '.card--new', DESKTOP);
export const ComEditorCelular: StoryObj = screen(author, returning, '.card--new', CELULAR);

const none = catalogServer([]);
/** O servidor ainda não tem campanha para jogar: o aviso e "Tentar de novo". */
export const SemCampanhas: StoryObj = screen(none, first, READY, DESKTOP);
export const SemCampanhasCelular: StoryObj = screen(none, first, READY, CELULAR);

const loading = { ...catalog, mode: 'loading' as const };
/** Procurando as campanhas: o aviso de espera enquanto o servidor não responde. */
export const Carregando: StoryObj = screen(loading, first, READY, DESKTOP);
export const CarregandoCelular: StoryObj = screen(loading, first, READY, CELULAR);

const down = { ...catalog, mode: 'down' as const };
/** O servidor não respondeu: a mensagem e "Tentar de novo". */
export const Falhou: StoryObj = screen(down, first, READY, DESKTOP);
export const FalhouCelular: StoryObj = screen(down, first, READY, CELULAR);
