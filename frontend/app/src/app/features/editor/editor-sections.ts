import { LORE_LIMITS } from '@shared/game/campaign-edit';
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
  /** O endereço depois de `roteiro` (`npcs`); com `byPosition`, cada item tem o seu (`npcs/2`). */
  path: string;
  byPosition: boolean;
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
    byPosition: true,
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
    byPosition: true,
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
    byPosition: true,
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
    byPosition: true,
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
    byPosition: true,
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
    byPosition: true,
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
    byPosition: true,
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
    byPosition: true,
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
    byPosition: false,
    title: 'Recursos',
    one: 'recurso',
    icon: 'sheet',
    about: 'Números que cada personagem e NPC carrega.',
    empty: 'Ainda não há recursos.',
  },
  {
    kind: 'sheet',
    part: 'logica',
    list: 'sheet',
    path: 'ficha',
    byPosition: false,
    title: 'Ficha',
    one: 'campo',
    icon: 'person',
    about: 'Os campos que cada jogador preenche e o kit inicial.',
    empty: 'Ainda não há campos.',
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

/** Os segmentos do endereço de um item, depois de `roteiro`: o próprio item, ou a página da seção se ela é uma só. */
export function pathOfItem(kind: ItemKind, position: number): string[] {
  const section = sectionOfKind(kind);
  return section.byPosition ? [section.path, String(position)] : [section.path];
}
