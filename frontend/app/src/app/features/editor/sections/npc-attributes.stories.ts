import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, inOrder, pressing, screen } from '../../../testing/screen';
import { RULES_CAMPAIGN, editorServer } from '../../../testing/demo-editor';

/**
 * Os atributos e a vida do NPC na seção NPCs do editor (#78). A tela é a de verdade: a story só abre o primeiro NPC
 * e, quando o estado pede, o grupo de atributos e os toques de quem os mexe.
 */
const meta: Meta = { title: 'Telas/Editor/NPC' };
export default meta;

const URL = '/c/sombra-do-vale/roteiro/npcs';
const READY = '#npcs-titulo';
const server = editorServer();
const OPEN_NPC = pressing('.list dv-disclosure summary');
const OPEN_ATTRIBUTES = pressing('dv-npc-attributes dv-disclosure summary');
const tap = (label: string) => pressing(`dv-npc-attributes button[aria-label="${label}"]`);

const standard = inOrder(OPEN_NPC);
const opened = inOrder(OPEN_NPC, OPEN_ATTRIBUTES);
/** A Força sobe para 4 (a vida acompanha). */
const changed = inOrder(OPEN_NPC, tap('Aumentar Força'), tap('Aumentar Força'));
/** Força no máximo (5) e Agilidade no mínimo (1): os botões do limite ficam bloqueados. */
const limits = inOrder(
  OPEN_NPC,
  tap('Aumentar Força'),
  tap('Aumentar Força'),
  tap('Aumentar Força'),
  tap('Diminuir Agilidade'),
);

/** O NPC como nasce: no padrão do sistema, com a vida que ele dá à vista e os atributos recolhidos. */
export const NoPadrao: StoryObj = screen(server, { url: URL }, READY, DESKTOP, standard);
export const NoPadraoCelular: StoryObj = screen(server, { url: URL }, READY, CELULAR, standard);

/** Os atributos abertos: um contador por atributo do sistema, com o padrão e onde cada um é usado. */
export const AtributosAbertos: StoryObj = screen(server, { url: URL }, READY, DESKTOP, opened);
export const AtributosAbertosCelular: StoryObj = screen(
  server,
  { url: URL },
  READY,
  CELULAR,
  opened,
);

/** A Força subiu para 4: a vida mostra o novo valor, e "Restaurar padrão" passa a agir. */
export const AtributoMudado: StoryObj = screen(server, { url: URL }, READY, DESKTOP, changed);
export const AtributoMudadoCelular: StoryObj = screen(
  server,
  { url: URL },
  READY,
  CELULAR,
  changed,
);

/** Os limites do sistema: Força no máximo (5) e Agilidade no mínimo (1). */
export const NosLimites: StoryObj = screen(server, { url: URL }, READY, DESKTOP, limits);
export const NosLimitesCelular: StoryObj = screen(server, { url: URL }, READY, CELULAR, limits);

const drawn = editorServer({ npcLife: { max_hp: null } });
/** Sistema em que a vida é sorteada: não há número a mostrar, e a linha diz por quê. */
export const VidaSorteada: StoryObj = screen(drawn, { url: URL }, READY, DESKTOP, standard);
export const VidaSorteadaCelular: StoryObj = screen(drawn, { url: URL }, READY, CELULAR, standard);

const failing = editorServer({ npcLife: 'error' });
/** A campanha tem erros: o servidor não calcula a vida, e a linha diz que está indisponível. */
export const VidaIndisponivel: StoryObj = screen(failing, { url: URL }, READY, DESKTOP, standard);
export const VidaIndisponivelCelular: StoryObj = screen(
  failing,
  { url: URL },
  READY,
  CELULAR,
  standard,
);

const withResources = editorServer({ fullCampaigns: { 'sombra-do-vale': RULES_CAMPAIGN } });
/** Com os recursos da campanha: "Recursos no começo" fica logo abaixo dos atributos. */
export const ComRecursos: StoryObj = screen(withResources, { url: URL }, READY, DESKTOP, changed);
export const ComRecursosCelular: StoryObj = screen(
  withResources,
  { url: URL },
  READY,
  CELULAR,
  changed,
);
