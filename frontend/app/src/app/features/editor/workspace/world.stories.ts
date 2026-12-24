import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, NOTEBOOK, tapping } from '../../../testing/screen';
import { desk } from '../../../testing/workspace/frame';

/**
 * Protótipo do editor novo (#169, subtarefa #175): o Mundo numa tela só. O app ainda não usa nada daqui. Dá para mexer em
 * tudo, mas nada é gravado e recarregar a story volta ao começo.
 */
const meta: Meta = { title: 'Telas/Editor novo/Mundo' };
export default meta;

/** Um local aberto: o índice à esquerda, a ficha no centro e o que se liga a ele à direita, com "Criar" em cada grupo. */
export const LocalAberto: StoryObj = desk('open="location:taverna"', DESKTOP);
export const LocalAbertoNotebook: StoryObj = desk('open="location:taverna"', NOTEBOOK);
export const LocalAbertoCelular: StoryObj = desk('open="location:taverna"', CELULAR);

/** No celular, o índice é a primeira coluna; tocar num item leva à ficha dele. */
export const IndiceCelular: StoryObj = desk('open="location:taverna" pane="index"', CELULAR);

/** Um NPC com "Avançado" aberto: disposição, arma, cena de morte e identificador saem do caminho do essencial. */
export const NpcAvancado: StoryObj = desk('open="npc:bram" [advanced]="true"', DESKTOP);
export const NpcAvancadoCelular: StoryObj = desk('open="npc:bram" [advanced]="true"', CELULAR);

/** O local que falta nasce dentro do próprio seletor "Onde começa", já escolhido, sem sair do NPC. */
export const CriarDentroDoSeletor: StoryObj = desk('open="npc:marta" [creating]="true"', DESKTOP);
export const CriarDentroDoSeletorCelular: StoryObj = desk(
  'open="npc:marta" [creating]="true"',
  CELULAR,
);

/** Um marco com as condições de começar e terminar editadas ali mesmo, com um grupo "ao menos uma destas". */
export const MarcoComCondicoes: StoryObj = desk('open="beat:ultima-vela"', DESKTOP);
export const MarcoComCondicoesCelular: StoryObj = desk('open="beat:ultima-vela"', CELULAR);

/** A busca atravessa todos os grupos e abre só os que têm resultado. */
export const Busca: StoryObj = desk('open="location:forja" query="vela"', DESKTOP);
export const BuscaCelular: StoryObj = desk(
  'open="location:forja" query="vela" pane="index"',
  CELULAR,
);

/** Uma campanha com 40 NPCs, agrupados por local para o índice continuar navegável. */
export const CampanhaGrande: StoryObj = desk(
  'data="grande" open="npc:marta" [byPlace]="true"',
  DESKTOP,
);
export const CampanhaGrandeCelular: StoryObj = desk(
  'data="grande" open="npc:marta" [byPlace]="true" pane="index"',
  CELULAR,
);

/** Campanha nova: abre no título e na premissa, com o primeiro local já no índice. */
export const CampanhaNova: StoryObj = desk('data="vazia" open="campaign:nova"', DESKTOP);
export const CampanhaNovaCelular: StoryObj = desk('data="vazia" open="campaign:nova"', CELULAR);

/** Um erro que impede de gravar: dito no topo, marcado no índice e escrito no campo. */
export const ComErro: StoryObj = desk('data="erro" open="npc:marta"', DESKTOP);
export const ComErroCelular: StoryObj = desk('data="erro" open="npc:marta"', CELULAR);

/** Campanha com mesas: os campos não se editam, e a saída é "Editar uma cópia". */
export const SoLeitura: StoryObj = desk('open="location:taverna" [locked]="true"', DESKTOP);
export const SoLeituraCelular: StoryObj = desk('open="location:taverna" [locked]="true"', CELULAR);

/** Removeu um item: a saída não pede confirmação, mas dá para desfazer, e o topo diz que há algo por gravar. */
export const Removido: StoryObj = desk('open="npc:bram"', DESKTOP, tapping('Remover'));
export const RemovidoCelular: StoryObj = desk('open="npc:bram"', CELULAR, tapping('Remover'));
