import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, screen, tapping } from '../../testing/screen';
import { SEATS_TWO, authorServer, catalogServer } from '../../testing/demo';

const meta: Meta = { title: 'Telas/Campanha/Mesas' };
export default meta;

const URL = '/c/sombra-do-vale/mesas';

const none = catalogServer();
/** Sem nenhuma mesa: a explicação do que é uma mesa e o botão de criar em destaque. */
export const Vazia: StoryObj = screen(none, { url: URL }, '#sem-mesas', DESKTOP);
export const VaziaCelular: StoryObj = screen(none, { url: URL }, '#sem-mesas', CELULAR);

/** Duas mesas guardadas neste navegador, a mais recente com "Continuar" e a outra com "Abrir". */
export const Guardadas: StoryObj = screen(
  none,
  { url: URL, seats: SEATS_TWO },
  '.saved__item',
  DESKTOP,
);
export const GuardadasCelular: StoryObj = screen(
  none,
  { url: URL, seats: SEATS_TWO },
  '.saved__item',
  CELULAR,
);

const author = authorServer();
/** No computador do servidor, a lista se divide em tabs por status. Em jogo: as guardadas (com o selo da fase) e as que existem só lá ("sem acesso aqui"). */
export const ComServidor: StoryObj = screen(
  author,
  { url: URL, seats: SEATS_TWO },
  '.saved__item',
  DESKTOP,
);
export const ComServidorCelular: StoryObj = screen(
  author,
  { url: URL, seats: SEATS_TWO },
  '.saved__item',
  CELULAR,
);

/** A tab Encerradas: a vencida e a perdida trocam "encerrada" pelo desfecho. */
export const Encerradas: StoryObj = screen(
  author,
  { url: `${URL}?aba=encerradas`, seats: SEATS_TWO },
  '.saved__item',
  DESKTOP,
);
export const EncerradasCelular: StoryObj = screen(
  author,
  { url: `${URL}?aba=encerradas`, seats: SEATS_TWO },
  '.saved__item',
  CELULAR,
);

/** A tab Arquivadas: ver o histórico, restaurar ou apagar de vez. */
export const Arquivadas: StoryObj = screen(
  author,
  { url: `${URL}?aba=arquivadas`, seats: SEATS_TWO },
  '.saved__restore',
  DESKTOP,
);
export const ArquivadasCelular: StoryObj = screen(
  author,
  { url: `${URL}?aba=arquivadas`, seats: SEATS_TWO },
  '.saved__restore',
  CELULAR,
);

/** O histórico de uma mesa arquivada, na folha, do início ao último turno. */
export const Historico: StoryObj = screen(
  author,
  { url: `${URL}?aba=arquivadas`, seats: SEATS_TWO },
  '.saved__restore',
  DESKTOP,
  tapping('Ver histórico'),
);
export const HistoricoCelular: StoryObj = screen(
  author,
  { url: `${URL}?aba=arquivadas`, seats: SEATS_TWO },
  '.saved__restore',
  CELULAR,
  tapping('Ver histórico'),
);

const onlyArchived = authorServer({ editorTables: {} });
/** Só arquivadas: nada em jogo nem encerrado, e a tab Arquivadas explica o que restaurar faz. */
export const SoArquivadas: StoryObj = screen(
  onlyArchived,
  { url: `${URL}?aba=arquivadas` },
  '.saved__restore',
  DESKTOP,
);
export const SoArquivadasCelular: StoryObj = screen(
  onlyArchived,
  { url: `${URL}?aba=arquivadas` },
  '.saved__restore',
  CELULAR,
);
