import type { IconName } from '@shared/ui/icon/icon';

/** Uma parte da campanha no menu: o rótulo, o ícone e o caminho depois de `/c/<campanha>`. */
export interface NavItem {
  label: string;
  icon: IconName;
  path: string[];
  /** Só fica "atual" na rota exata (a visão geral e o começo do roteiro são prefixo das outras). */
  exact: boolean;
}

/** Um grupo de itens do menu, com o título dele. */
export interface NavGroup {
  title: string;
  items: NavItem[];
}

/** O que se faz com a campanha: vê-la e abrir mesas. */
export const PLAY: NavGroup = {
  title: 'Campanha',
  items: [
    { label: 'Visão geral', icon: 'book', path: [], exact: true },
    { label: 'Mesas', icon: 'table', path: ['mesas'], exact: false },
  ],
};

/** O roteiro, em grupos pelo que o autor está fazendo: o todo, o mundo, a história e as regras do jogo. */
export const SCRIPT: readonly NavGroup[] = [
  {
    title: 'Roteiro',
    items: [
      { label: 'Geral', icon: 'scroll', path: ['roteiro'], exact: true },
      { label: 'Prévia', icon: 'eye', path: ['roteiro', 'previa'], exact: false },
    ],
  },
  {
    title: 'Mundo',
    items: [
      { label: 'Locais', icon: 'map', path: ['roteiro', 'locais'], exact: false },
      { label: 'NPCs', icon: 'person', path: ['roteiro', 'npcs'], exact: false },
      { label: 'Facções', icon: 'flag', path: ['roteiro', 'faccoes'], exact: false },
    ],
  },
  {
    title: 'História',
    items: [
      { label: 'Marcos', icon: 'go', path: ['roteiro', 'marcos'], exact: false },
      { label: 'Fatos', icon: 'info', path: ['roteiro', 'fatos'], exact: false },
      { label: 'Crônica', icon: 'book', path: ['roteiro', 'cronica'], exact: false },
    ],
  },
  {
    title: 'Mecânica',
    items: [
      { label: 'Recursos', icon: 'sheet', path: ['roteiro', 'recursos'], exact: false },
      { label: 'Ficha', icon: 'person', path: ['roteiro', 'ficha'], exact: false },
      { label: 'Regras', icon: 'scroll', path: ['roteiro', 'regras'], exact: false },
      { label: 'Ações', icon: 'go', path: ['roteiro', 'acoes'], exact: false },
    ],
  },
];

/** O caminho de um endereço, sem a busca e a âncora (`/c/x/roteiro?aba=1#a` vira `/c/x/roteiro`). */
export function pathOf(url: string): string {
  return url.split(/[?#]/)[0] ?? '';
}

/**
 * A parte da campanha em que o endereço está, sem o `/c/<campanha>` (`roteiro/regras/2`). Gravar a campanha nova troca
 * o id no endereço sem trocar de parte: comparar por aqui não confunde as duas coisas.
 */
export function partOf(url: string): string {
  return pathOf(url).split('/').slice(3).join('/');
}
