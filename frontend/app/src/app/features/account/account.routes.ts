import { Routes, UrlMatcher } from '@angular/router';
import { AccountPage } from './pages/account-page/account-page';

/**
 * `/conta` e `/conta/:section` são a mesma tela: um único segmento é a seção. Com um matcher, a rota é uma só, então ir de
 * uma seção a outra não recria a página (a conta, as listas e o foco ficam). Duas partes ou mais não casam com nada.
 */
export const accountMatcher: UrlMatcher = (segments) => {
  const [section] = segments;
  if (section === undefined) {
    return { consumed: [] };
  }
  return segments.length === 1 ? { consumed: segments, posParams: { section } } : null;
};

export const ACCOUNT_ROUTES: Routes = [{ matcher: accountMatcher, component: AccountPage }];
