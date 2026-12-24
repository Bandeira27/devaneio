import type { IconName } from '@shared/ui/icon/icon';

/** Uma parte da campanha no menu: o rótulo, o ícone e o caminho depois de `/c/<campanha>`. */
export interface NavItem {
  label: string;
  icon: IconName;
  path: string[];
  /** Só fica "atual" na rota exata (a visão geral é prefixo das outras). */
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

/** O editor da campanha, só para quem o servidor atende: uma entrada, porque o índice do que há nela mora na própria tela. */
export const EDITOR: NavItem = {
  label: 'Editor',
  icon: 'scroll',
  path: ['roteiro'],
  exact: false,
};

/** O endereço é o do editor de uma campanha? */
export function inEditor(url: string): boolean {
  return /^\/c\/[^/]+\/roteiro(?:\/|$)/.test(pathOf(url));
}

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
