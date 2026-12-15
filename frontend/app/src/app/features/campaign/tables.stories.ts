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
/** No computador do servidor: além das guardadas, as que existem só lá ("sem acesso aqui") e as arquivadas. */
export const ComServidor: StoryObj = screen(
  author,
  { url: URL, seats: SEATS_TWO },
  '.saved__restore',
  DESKTOP,
);
export const ComServidorCelular: StoryObj = screen(
  author,
  { url: URL, seats: SEATS_TWO },
  '.saved__restore',
  CELULAR,
);

/** O histórico de uma mesa arquivada, na folha, do início ao último turno. */
export const Historico: StoryObj = screen(
  author,
  { url: URL, seats: SEATS_TWO },
  '.saved__restore',
  DESKTOP,
  tapping('Ver histórico'),
);
export const HistoricoCelular: StoryObj = screen(
  author,
  { url: URL, seats: SEATS_TWO },
  '.saved__restore',
  CELULAR,
  tapping('Ver histórico'),
);

const onlyArchived = authorServer({ editorTables: {} });
/** Só arquivadas: nada em jogo, e a lista de arquivadas explica o que restaurar faz. */
export const SoArquivadas: StoryObj = screen(
  onlyArchived,
  { url: URL },
  '.saved__restore',
  DESKTOP,
);
export const SoArquivadasCelular: StoryObj = screen(
  onlyArchived,
  { url: URL },
  '.saved__restore',
  CELULAR,
);
