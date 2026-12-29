import type { Meta, StoryObj } from '@storybook/angular-vite';
import type { ValidationReport } from '@contract/api_responses';
import { LLM_NONE } from '../../../testing/fake-llm';
import { REPORT_RULES, editorServer } from '../../../testing/demo-editor';
import {
  CELULAR,
  DESKTOP,
  NOTEBOOK,
  filling,
  inOrder,
  pressing,
  screen,
} from '../../../testing/screen';
import { BROKEN, CROWDED, VALE } from '../../../testing/workspace/campaign';

/**
 * O Mundo do editor (#169): o índice, a ficha do item aberto e o que se liga a ele, com as condições no próprio marco ou
 * fato. É a tela de verdade, ligada a um servidor de mentira; nada é gravado.
 */
const meta: Meta = { title: 'Telas/Editor novo/Mundo' };
export default meta;

const BASE = '/c/sombra-do-vale/roteiro';
const READY = 'dv-editor-index';
const at = (path: string) => ({ url: `${BASE}/${path}` });
const server = editorServer({ fullCampaigns: { 'sombra-do-vale': VALE }, report: REPORT_RULES });

/** Um local aberto: o índice, a ficha e o que se liga a ele, com "Criar" em cada grupo. */
export const LocalAberto: StoryObj = screen(server, at('locais/2'), READY, DESKTOP);
export const LocalAbertoNotebook: StoryObj = screen(server, at('locais/2'), READY, NOTEBOOK);
export const LocalAbertoCelular: StoryObj = screen(server, at('locais/2'), READY, CELULAR);

/** A página de um grupo: para que serve e criar um. No celular ela é o índice, com o grupo aberto. */
export const Grupo: StoryObj = screen(server, at('npcs'), READY, DESKTOP);
export const IndiceCelular: StoryObj = screen(server, at('npcs'), READY, CELULAR);

/** Um NPC, com a conversa, os atributos e os recursos dele. */
export const Npc: StoryObj = screen(server, at('npcs/2'), READY, DESKTOP);
export const NpcCelular: StoryObj = screen(server, at('npcs/2'), READY, CELULAR);

/** Um marco com as condições de começar e terminar editadas ali mesmo. */
export const MarcoComCondicoes: StoryObj = screen(server, at('marcos/2'), READY, DESKTOP);
export const MarcoComCondicoesCelular: StoryObj = screen(server, at('marcos/2'), READY, CELULAR);

export const Faccao: StoryObj = screen(server, at('faccoes/0'), READY, DESKTOP);
export const Fato: StoryObj = screen(server, at('fatos/0'), READY, DESKTOP);
export const FatoCelular: StoryObj = screen(server, at('fatos/0'), READY, CELULAR);
export const Cronica: StoryObj = screen(server, at('cronica/0'), READY, DESKTOP);

/** Criando um NPC já no local aberto, sem sair dele. */
const creating = inOrder(
  pressing('dv-item-links .group button'),
  filling('dv-item-links [data-new-name]', 'Moleiro'),
);
export const CriarLigado: StoryObj = screen(server, at('locais/2'), READY, DESKTOP, creating);
export const CriarLigadoCelular: StoryObj = screen(
  server,
  at('locais/2'),
  READY,
  CELULAR,
  creating,
);

/** A busca atravessa o Mundo e a Lógica e traz só os grupos com resultado. */
const searching = filling('dv-editor-index input', 'vela');
export const Busca: StoryObj = screen(server, at('locais/2'), READY, DESKTOP, searching);
export const BuscaCelular: StoryObj = screen(server, at('locais'), READY, CELULAR, searching);

const crowded = editorServer({ fullCampaigns: { 'sombra-do-vale': CROWDED } });
/** Com 40 NPCs, o índice os agrupa por local. */
const grouping = pressing('dv-editor-index .by-place');
export const CampanhaGrande: StoryObj = screen(crowded, at('npcs/3'), READY, DESKTOP, grouping);
export const CampanhaGrandeCelular: StoryObj = screen(
  crowded,
  at('npcs'),
  READY,
  CELULAR,
  grouping,
);

/** Uma campanha nova: abre na própria campanha, ainda por gravar. */
const NEW = { url: '/c/nova/roteiro' };
const blank = editorServer({}, { view: LLM_NONE });
export const CampanhaNova: StoryObj = screen(blank, NEW, READY, DESKTOP);
export const CampanhaNovaCelular: StoryObj = screen(blank, NEW, READY, CELULAR);

const report: ValidationReport = {
  ...REPORT_RULES,
  ok: false,
  errors: [
    {
      path: 'npcs.3.location_id',
      message: 'o local "moinho" não existe.',
      kind: 'general',
      rules: [],
      detail: 'o local "moinho" não existe.',
      about: [{ kind: 'npc', id: 'marta' }],
    },
  ],
};
const broken = editorServer({ fullCampaigns: { 'sombra-do-vale': BROKEN }, report });
/** Um erro que impede de gravar: dito no topo, marcado no índice e escrito no campo. */
export const ComErro: StoryObj = screen(broken, at('npcs/3'), READY, DESKTOP);
export const ComErroCelular: StoryObj = screen(broken, at('npcs/3'), READY, CELULAR);

const locked = editorServer({
  fullCampaigns: { 'sombra-do-vale': VALE },
  editorCampaigns: [
    { id: 'sombra-do-vale', title: 'A Sombra do Vale', writable: false, version: 'v1' },
  ],
});
/** Campanha com mesas: os campos não se editam, e a saída é "Editar uma cópia". */
export const SoLeitura: StoryObj = screen(locked, at('locais/2'), READY, DESKTOP);
export const SoLeituraCelular: StoryObj = screen(locked, at('locais/2'), READY, CELULAR);

/** Removeu um item: não pede confirmação, mas dá para desfazer, e o topo diz que há algo por gravar. */
const removing = pressing('.tools__remove');
export const Removido: StoryObj = screen(server, at('npcs/2'), READY, DESKTOP, removing);
export const RemovidoCelular: StoryObj = screen(server, at('npcs/2'), READY, CELULAR, removing);
