import type { Routes } from '@angular/router';
import { routes } from '../../../app.routes';
import { EDITOR_ROUTES } from '../../../features/editor/editor.routes';
import { EditorPage } from '../../../features/editor/pages/edit-page/edit-page';
import { DemoDraftPage, type DraftSetup } from './draft-page';
import { DemoDraftsHome, type DraftRow } from './drafts-home';

/** As rotas do app com a tela inicial e a página do editor trocadas pelas do protótipo; o resto é o de verdade. */
export function draftRoutes(setup: DraftSetup, drafts: readonly DraftRow[] = []): Routes {
  const editor: Routes = EDITOR_ROUTES.map((route) =>
    route.component === EditorPage
      ? {
          path: '',
          component: DemoDraftPage,
          data: { setup },
          ...(route.children ? { children: route.children } : {}),
        }
      : route,
  );
  const swap = (all: Routes): Routes =>
    all.map((route) => {
      if (route.path === 'roteiro') {
        return { path: 'roteiro', children: editor };
      }
      if (route.title === 'Início') {
        return { path: '', pathMatch: 'full', component: DemoDraftsHome, data: { drafts } };
      }
      return route.children ? { ...route, children: swap(route.children) } : route;
    });
  return swap(routes);
}
