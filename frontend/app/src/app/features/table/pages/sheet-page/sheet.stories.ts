import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, screen, tapping } from '../../../../testing/screen';
import {
  DEMO_TABLE,
  MIRA_COMPLETA,
  MIRA_VAZIA,
  SEAT_PLAYER,
  demoServer,
  demoTable,
  richRules,
  table,
  tableWith,
} from '../../../../testing/demo';

const meta: Meta = { title: 'Telas/Mesa/Ficha' };
export default meta;

const SEAT = { url: `/mesa/${DEMO_TABLE}/ficha`, seats: SEAT_PLAYER };
const GAME = { url: `/mesa/${DEMO_TABLE}`, seats: SEAT_PLAYER };
const READY = '.dv-card--page';
const withMira = (mira: typeof MIRA_COMPLETA) =>
  demoServer(demoTable(tableWith(mira), [], undefined, { rules: richRules() }));

const full = withMira(MIRA_COMPLETA);
/** A ficha cheia: vida, atributos, mana, inventário e os campos que o autor pediu (um deles só do dono e do anfitrião). */
export const PersonagemCompleto: StoryObj = screen(full, SEAT, READY, DESKTOP);
export const PersonagemCompletoCelular: StoryObj = screen(full, SEAT, READY, CELULAR);

const empty = withMira(MIRA_VAZIA);
/** Recém-criada: sem itens e com os campos em branco, e o "Salvar ficha" só libera depois de uma mudança. */
export const CamposVazios: StoryObj = screen(empty, SEAT, READY, DESKTOP);
export const CamposVaziosCelular: StoryObj = screen(empty, SEAT, READY, CELULAR);

const noCharacter = demoServer(
  demoTable(
    table({
      players: table().players.map((p) => (p.id === 'p2' ? { ...p, character_ids: [] } : p)),
    }),
    [],
    undefined,
    { rules: richRules() },
  ),
);
/** Quem entrou e ainda não criou o personagem: a ficha ensina o caminho em vez de ficar vazia. */
export const SemPersonagem: StoryObj = screen(noCharacter, SEAT, 'main', DESKTOP);
export const SemPersonagemCelular: StoryObj = screen(noCharacter, SEAT, 'main', CELULAR);

const loading = { ...full, mode: 'loading' as const };
/** Abrindo a ficha: a chave de abertura até o servidor responder. */
export const Carregando: StoryObj = screen(loading, SEAT, 'main', DESKTOP);
export const CarregandoCelular: StoryObj = screen(loading, SEAT, 'main', CELULAR);

const down = { ...full, mode: 'down' as const };
/** O servidor não respondeu: a mensagem, "Tentar de novo" e a volta ao início. */
export const Falhou: StoryObj = screen(down, SEAT, '.dv-page', DESKTOP);
export const FalhouCelular: StoryObj = screen(down, SEAT, '.dv-page', CELULAR);

/** A folha da ficha, aberta de dentro da mesa pelo botão Ações. */
export const FolhaFicha: StoryObj = screen(
  full,
  GAME,
  '.table__layout',
  DESKTOP,
  tapping('Ações', 'Ficha'),
);
export const FolhaFichaCelular: StoryObj = screen(
  full,
  GAME,
  '.table__layout',
  CELULAR,
  tapping('Ações', 'Ficha'),
);

/** A folha de teste de habilidade: as habilidades do sistema e a dificuldade. */
export const FolhaTeste: StoryObj = screen(
  full,
  GAME,
  '.table__layout',
  DESKTOP,
  tapping('Ações', 'Testar habilidade'),
);
export const FolhaTesteCelular: StoryObj = screen(
  full,
  GAME,
  '.table__layout',
  CELULAR,
  tapping('Ações', 'Testar habilidade'),
);

/** A folha de ataque: o alvo e a arma. */
export const FolhaAtaque: StoryObj = screen(
  full,
  GAME,
  '.table__layout',
  DESKTOP,
  tapping('Ações', 'Atacar'),
);
export const FolhaAtaqueCelular: StoryObj = screen(
  full,
  GAME,
  '.table__layout',
  CELULAR,
  tapping('Ações', 'Atacar'),
);

/** A folha de ida: os destinos que a cena oferece. */
export const FolhaIr: StoryObj = screen(full, GAME, '.table__layout', DESKTOP, tapping('Ir'));
export const FolhaIrCelular: StoryObj = screen(
  full,
  GAME,
  '.table__layout',
  CELULAR,
  tapping('Ir'),
);
