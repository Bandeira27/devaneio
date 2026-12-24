import { LORE_LIMITS, SHEET_LIMITS } from '@shared/game/campaign-edit';
import type { ItemKind } from '@shared/game/references';
import type { IconName } from '@shared/ui/icon/icon';

/** Os dois editores da campanha: escrever o mundo e montar a lógica. */
export type EditorPart = 'mundo' | 'logica';

/** As listas de itens da campanha. */
export type ListName =
  | 'locations'
  | 'npcs'
  | 'factions'
  | 'beats'
  | 'facts'
  | 'lore'
  | 'resources'
  | 'sheet'
  | 'rules'
  | 'actions';

/** Um tipo de item no editor: onde ele mora na campanha e no endereço, e como a tela o chama. */
export interface EditorSection {
  kind: ItemKind;
  part: EditorPart;
  /** A lista da campanha (`npcs`). */
  list: ListName;
  /** O endereço depois de `roteiro` (`npcs`); cada item tem o seu (`npcs/2`). */
  path: string;
  title: string;
  /** Um só, para "Criar local". */
  one: string;
  icon: IconName;
  /** Para que serve, dito na página do grupo. */
  about: string;
  /** O que dizer quando não há nenhum. */
  empty: string;
  max?: number;
}

/** Os tipos de item, na ordem do índice. */
export const SECTIONS: readonly EditorSection[] = [
  {
    kind: 'location',
    part: 'mundo',
    list: 'locations',
    path: 'locais',
    title: 'Locais',
    one: 'local',
    icon: 'map',
    about: 'Os lugares da história e como se vai de um a outro.',
    empty: 'Ainda não há locais. A campanha precisa de pelo menos um.',
  },
  {
    kind: 'npc',
    part: 'mundo',
    list: 'npcs',
    path: 'npcs',
    title: 'NPCs',
    one: 'NPC',
    icon: 'person',
    about: 'As pessoas e criaturas que o grupo encontra.',
    empty: 'Ainda não há NPCs.',
  },
  {
    kind: 'faction',
    part: 'mundo',
    list: 'factions',
    path: 'faccoes',
    title: 'Facções',
    one: 'facção',
    icon: 'flag',
    about: 'Grupos com metas próprias. Opcional.',
    empty: 'Ainda não há facções.',
  },
  {
    kind: 'beat',
    part: 'mundo',
    list: 'beats',
    path: 'marcos',
    title: 'Marcos',
    one: 'marco',
    icon: 'go',
    about: 'Os passos da trama. Sem condições, só o anfitrião move o marco.',
    empty: 'Ainda não há marcos.',
  },
  {
    kind: 'fact',
    part: 'mundo',
    list: 'facts',
    path: 'fatos',
    title: 'Fatos',
    one: 'fato',
    icon: 'info',
    about:
      'Verdades que os jogadores ainda não conhecem. Ficam escondidos até serem revelados: pelas condições, ou pelo anfitrião.',
    empty: 'Ainda não há fatos.',
  },
  {
    kind: 'lore',
    part: 'mundo',
    list: 'lore',
    path: 'cronica',
    title: 'Crônica',
    one: 'página',
    icon: 'book',
    about: `A história do mundo, em páginas que todo jogador lê no Livro, desde o começo. Segredo não vai aqui: use os Fatos. Até ${LORE_LIMITS.pages} páginas, com título de até ${LORE_LIMITS.title} caracteres.`,
    empty: 'Ainda não há páginas. A crônica é opcional.',
    max: LORE_LIMITS.pages,
  },
  {
    kind: 'rule',
    part: 'logica',
    list: 'rules',
    path: 'regras',
    title: 'Regras',
    one: 'regra',
    icon: 'scroll',
    about: 'O que acontece sozinho: “quando… então…”.',
    empty: 'Ainda não há regras.',
  },
  {
    kind: 'action',
    part: 'logica',
    list: 'actions',
    path: 'acoes',
    title: 'Ações',
    one: 'ação',
    icon: 'attack',
    about: 'O que os jogadores ou o anfitrião podem fazer além das ações de sempre.',
    empty: 'Ainda não há ações.',
  },
  {
    kind: 'resource',
    part: 'logica',
    list: 'resources',
    path: 'recursos',
    title: 'Recursos',
    one: 'recurso',
    icon: 'sheet',
    about:
      'Números que cada personagem e NPC carrega, com mínimo e máximo: estresse, fé, munição. As regras e as fórmulas usam os que todos veem.',
    empty: 'Ainda não há recursos nesta campanha.',
  },
  {
    kind: 'sheet',
    part: 'logica',
    list: 'sheet',
    path: 'ficha',
    title: 'Ficha',
    one: 'campo',
    icon: 'person',
    about: `Campos que cada jogador preenche ao criar o personagem, além dos atributos e recursos do sistema: classe, história, alcunha. Ele pode mudá-los depois. Até ${SHEET_LIMITS.fields} campos.`,
    empty: 'Ainda não há campos. A ficha tem só os atributos e os recursos.',
    max: SHEET_LIMITS.fields,
  },
];

/** A seção de um tipo de item. */
export function sectionOfKind(kind: ItemKind): EditorSection {
  const found = SECTIONS.find((s) => s.kind === kind);
  if (found === undefined) {
    throw new Error(`tipo de item sem seção no editor: ${kind}`);
  }
  return found;
}

/** Os segmentos do endereço de um item, depois de `roteiro`. */
export function pathOfItem(kind: ItemKind, position: number): string[] {
  return [sectionOfKind(kind).path, String(position)];
}
