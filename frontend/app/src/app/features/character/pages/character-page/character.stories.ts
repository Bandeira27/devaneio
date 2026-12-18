import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, filling, inOrder, pressing, screen } from '../../../../testing/screen';
import {
  DEMO_TABLE,
  SEAT_PLAYER,
  SEAT_PLAYER_BY_ACCOUNT,
  WITH_AI,
  demoServer,
  demoTable,
  lobbyTable,
  richRules,
  seatHost,
} from '../../../../testing/demo';
import { ACCOUNT_LIBRARY, accountServer } from '../../../../testing/demo-account';
import { rulesView } from '../../../../testing/fixtures';

const meta: Meta = { title: 'Telas/Personagem/Criar' };
export default meta;

const URL = `/mesa/${DEMO_TABLE}/personagem`;
const READY = '.dv-stage';
const FORM = 'input[autocomplete="nickname"]';
const player = { url: URL, seats: SEAT_PLAYER };
const noCharacter = lobbyTable('mira', { zed: true }, ['mira', 'zed']);
const plain = demoServer(demoTable(noCharacter, [], undefined, { maxHp: 10 }));

/** Quem foi convidado, com o sistema básico: só o nome e os atributos de partida. */
export const Basico: StoryObj = screen(plain, player, READY, DESKTOP);
export const BasicoCelular: StoryObj = screen(plain, player, READY, CELULAR);

const rich = demoServer(demoTable(noCharacter, [], undefined, { rules: richRules(), maxHp: 12 }));
/** O sistema do autor: campos da ficha (origem, postura, segredo), o kit de partida e a vida que os atributos dão. */
export const ComFichaDoAutor: StoryObj = screen(rich, player, READY, DESKTOP);
export const ComFichaDoAutorCelular: StoryObj = screen(rich, player, READY, CELULAR);

/** Os atributos abertos para ajustar, com o botão de restaurar o padrão. */
export const AjustandoAtributos: StoryObj = screen(
  rich,
  player,
  READY,
  DESKTOP,
  pressing('dv-disclosure summary'),
);
export const AjustandoAtributosCelular: StoryObj = screen(
  rich,
  player,
  READY,
  CELULAR,
  pressing('dv-disclosure summary'),
);

const budgeted = (budget: number) =>
  demoServer(
    demoTable(noCharacter, [], undefined, {
      rules: { ...rulesView(), attribute_budget: budget },
      maxHp: 10,
    }),
  );

/** O sistema fixa o total: sobram pontos, os atributos abrem sozinhos e o botão de salvar fica travado. */
export const TotalFaltando: StoryObj = screen(budgeted(6), player, READY, DESKTOP);
export const TotalFaltandoCelular: StoryObj = screen(budgeted(6), player, READY, CELULAR);

/** A soma bate com o total: a tela confirma que tudo foi gasto e o botão está livre. */
export const TotalCompleto: StoryObj = screen(
  budgeted(4),
  player,
  READY,
  DESKTOP,
  pressing('dv-disclosure summary'),
);

/** Passou do total: a tela diz quantos pontos passam e o botão volta a travar. */
export const TotalPassando: StoryObj = screen(
  budgeted(4),
  player,
  READY,
  DESKTOP,
  inOrder(pressing('dv-disclosure summary'), pressing('[aria-label="Aumentar Força"]')),
);
export const TotalPassandoCelular: StoryObj = screen(
  budgeted(4),
  player,
  READY,
  CELULAR,
  inOrder(pressing('dv-disclosure summary'), pressing('[aria-label="Aumentar Força"]')),
);

/** Tocar em criar sem nome: o campo diz o que falta. */
export const SemNome: StoryObj = screen(
  plain,
  player,
  READY,
  DESKTOP,
  inOrder(filling(FORM, ''), pressing('button[type="submit"]')),
);
export const SemNomeCelular: StoryObj = screen(
  plain,
  player,
  READY,
  CELULAR,
  inOrder(filling(FORM, ''), pressing('button[type="submit"]')),
);

const refusing = demoServer(
  demoTable(noCharacter, [], undefined, { commandError: 'Esta mesa já começou.' }),
);
/** O servidor recusou criar o personagem: a mensagem dele no formulário. */
export const Recusado: StoryObj = screen(
  refusing,
  player,
  READY,
  DESKTOP,
  pressing('button[type="submit"]'),
);
export const RecusadoCelular: StoryObj = screen(
  refusing,
  player,
  READY,
  CELULAR,
  pressing('button[type="submit"]'),
);

const withAi = demoServer(
  demoTable({
    ...noCharacter,
    llm: { ...WITH_AI, notice: 'O texto livre e a ficha vão para o modelo do anfitrião.' },
  }),
);
/** Com o mestre de IA ligado: o aviso de privacidade do que ele recebe, para abrir se a pessoa quiser. */
export const ComMestreDeIA: StoryObj = screen(withAi, player, READY, DESKTOP);
export const ComMestreDeIACelular: StoryObj = screen(withAi, player, READY, CELULAR);

const hostNoCharacter = demoServer(demoTable(lobbyTable('host', {}, [])));
/** A anfitriã cria o próprio personagem antes de chamar o grupo: o mesmo formulário, com a nota de anfitriã. */
export const Anfitria: StoryObj = screen(
  hostNoCharacter,
  { url: URL, seats: seatHost() },
  READY,
  DESKTOP,
);
export const AnfitriaCelular: StoryObj = screen(
  hostNoCharacter,
  { url: URL, seats: seatHost() },
  READY,
  CELULAR,
);

const loading = { ...plain, mode: 'loading' as const };
/** Abrindo o personagem: a chave de abertura até o servidor responder. */
export const Carregando: StoryObj = screen(loading, player, 'main', DESKTOP);
export const CarregandoCelular: StoryObj = screen(loading, player, 'main', CELULAR);

const down = { ...plain, mode: 'down' as const };
/** O servidor não respondeu: o erro e o botão para tentar de novo. */
export const Falhou: StoryObj = screen(down, player, 'dv-state', DESKTOP);
export const FalhouCelular: StoryObj = screen(down, player, 'dv-state', CELULAR);

const library = {
  ...accountServer(ACCOUNT_LIBRARY),
  tables: { [DEMO_TABLE]: demoTable(noCharacter, [], undefined, { rules: richRules() }) },
};
const viaAccount = { url: URL, seats: SEAT_PLAYER_BY_ACCOUNT };
/** Com conta: os personagens da biblioteca para escolher, em vez de criar do zero. */
export const ComBiblioteca: StoryObj = screen(library, viaAccount, READY, DESKTOP);
export const ComBibliotecaCelular: StoryObj = screen(library, viaAccount, READY, CELULAR);
