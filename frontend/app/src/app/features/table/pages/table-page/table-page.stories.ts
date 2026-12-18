import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, screen, tapping } from '../../../../testing/screen';
import {
  CHAT,
  DEMO_TABLE,
  SEAT_PLAYER,
  arrival,
  defeatArrival,
  downArrival,
  markedDeathArrival,
  character,
  demoServer,
  demoTable,
  events,
  party,
  state,
  table,
  WITH_AI,
} from '../../../../testing/demo';

const meta: Meta = { title: 'Telas/Mesa/Em jogo' };
export default meta;

const URL = { url: `/mesa/${DEMO_TABLE}`, seats: SEAT_PLAYER };
const READY = '.table__layout';

/** A vez da Mira: o grupo, a cena, a história já lida e as ações liberadas. */
export const SuaVez: StoryObj = screen(demoServer(demoTable()), URL, READY, DESKTOP);
export const SuaVezCelular: StoryObj = screen(demoServer(demoTable()), URL, READY, CELULAR);

const acted = demoServer(demoTable(table({ acted: { mira: 3 } })));
/** A Mira já agiu: a linha diz quem falta e as ações ficam travadas até o turno fechar. */
export const JaAgiu: StoryObj = screen(acted, URL, READY, DESKTOP);
export const JaAgiuCelular: StoryObj = screen(acted, URL, READY, CELULAR);

const down = demoServer(demoTable(table({ state: state(3, party({ mira: 0 })) })));
/** A Mira está a 0 de vida: fora de combate, o grupo segue sem ela. */
export const ForaDeCombate: StoryObj = screen(down, URL, READY, DESKTOP);
export const ForaDeCombateCelular: StoryObj = screen(down, URL, READY, CELULAR);

const none = demoServer(
  demoTable(
    table({
      players: table().players.map((p) => (p.id === 'p2' ? { ...p, character_ids: [] } : p)),
      state: state(3, { zed: character('zed', 'Zed', 5), ana: character('ana', 'Ana', 8) }),
    }),
  ),
);
/** Quem entrou e ainda não criou o personagem: o aviso com o caminho para criá-lo. */
export const SemPersonagem: StoryObj = screen(none, URL, READY, DESKTOP);
export const SemPersonagemCelular: StoryObj = screen(none, URL, READY, CELULAR);

const paused = demoServer(demoTable(table({ phase: 'paused' })));
/** O anfitrião pausou a partida: dá para ler a história, não para agir. */
export const Pausada: StoryObj = screen(paused, URL, READY, DESKTOP);
export const PausadaCelular: StoryObj = screen(paused, URL, READY, CELULAR);

const arriving = demoServer(demoTable(table(), [arrival()]));
/** O que chega depois da abertura: o texto novo espera a vez, aparece aos poucos e a cena e o grupo só mudam depois dele. Recarregue a story para ver de novo. */
export const Revelacao: StoryObj = screen(arriving, URL, READY, DESKTOP);
export const RevelacaoCelular: StoryObj = screen(arriving, URL, READY, CELULAR);

const falling = demoServer(demoTable(table(), [downArrival()]));
/** O lobo derruba o Zed: depois do texto, a vela dele se apaga por cima da história e a linha dele na faixa fica cinza e pulsa. Recarregue para ver de novo. */
export const QuedaDeUmPersonagem: StoryObj = screen(falling, URL, READY, DESKTOP);
export const QuedaDeUmPersonagemCelular: StoryObj = screen(falling, URL, READY, CELULAR);

const marked = demoServer(demoTable(table(), [markedDeathArrival()]));
/** O Lobo cinzento tem a marca do autor: quando morre, a caveira cai e rola por cima da história. Recarregue para ver de novo. */
export const MorteComCaveira: StoryObj = screen(marked, URL, READY, DESKTOP);
export const MorteComCaveiraCelular: StoryObj = screen(marked, URL, READY, CELULAR);

const defeat = demoServer(demoTable(table(), [defeatArrival()]));
/** O último do grupo cai: uma caveira por personagem, cada uma numa pose, e só depois o cartão de Derrota. Recarregue para ver de novo. */
export const DerrotaDoGrupo: StoryObj = screen(defeat, URL, READY, DESKTOP);
export const DerrotaDoGrupoCelular: StoryObj = screen(defeat, URL, READY, CELULAR);

const chat = demoServer(demoTable(table(), [], events(12, undefined, { chat: CHAT, chat_seq: 2 })));
/** A conversa do grupo aberta: o que os jogadores dizem entre si, sem passar pelo mestre. */
export const ConversaDoGrupo: StoryObj = screen(chat, URL, READY, DESKTOP, tapping('Conversa'));
export const ConversaDoGrupoCelular: StoryObj = screen(
  chat,
  URL,
  READY,
  CELULAR,
  tapping('Conversa'),
);

const withAi = demoServer(demoTable(table({ llm: WITH_AI })));
/**
 * Com o mestre de IA ligado a barra ganha o "Falar" (e o texto livre nas conversas). No celular são quatro botões
 * (Ações, Ir, Falar e Conversa) e não cabem numa linha: a barra quebra e o último ocupa a linha de baixo.
 */
export const ComMestreDeIA: StoryObj = screen(withAi, URL, READY, DESKTOP);
export const ComMestreDeIACelular: StoryObj = screen(withAi, URL, READY, CELULAR);

const talk = demoServer(demoTable());
/** Falar com o Irmão Vael: a folha com os assuntos abertos e o campo livre. */
export const ConversarComNpc: StoryObj = screen(
  talk,
  URL,
  READY,
  DESKTOP,
  tapping('Ações', 'Conversar'),
);
export const ConversarComNpcCelular: StoryObj = screen(
  talk,
  URL,
  READY,
  CELULAR,
  tapping('Ações', 'Conversar'),
);

const offline = demoServer(demoTable(table(), [{ at: 2000, drop: true }]));
/** A rede some: o selo mostra que a mesa está sem conexão e as ações dizem por que não dá para agir. */
export const SemConexao: StoryObj = screen(offline, URL, READY, DESKTOP);
export const SemConexaoCelular: StoryObj = screen(offline, URL, READY, CELULAR);

const loading = { ...demoServer(demoTable()), mode: 'loading' as const };
/** Abrindo a mesa: a chave de abertura até o servidor responder. */
export const Carregando: StoryObj = screen(loading, URL, 'main', DESKTOP);
export const CarregandoCelular: StoryObj = screen(loading, URL, 'main', CELULAR);

const failed = { ...demoServer(demoTable()), mode: 'down' as const };
/** O servidor não respondeu: a mensagem, "Tentar de novo" e o caminho de volta. */
export const Falhou: StoryObj = screen(failed, URL, '.dv-page', DESKTOP);
export const FalhouCelular: StoryObj = screen(failed, URL, '.dv-page', CELULAR);
