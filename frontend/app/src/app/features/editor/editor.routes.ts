import { Routes } from '@angular/router';
import type { CanDeactivateFn } from '@angular/router';
import { SECTIONS } from './editor-sections';
import { EditorPage } from './pages/edit-page/edit-page';
import { GroupPage } from './pages/group-page/group-page';
import { ItemPage } from './pages/item-page/item-page';
import { ActionsSection } from './sections/actions-section';
import { PreviewSection } from './sections/preview-section';
import { RulesSection } from './sections/rules-section';
import { SheetSection } from './sections/sheet-section';

/** Sair da edição salva o rascunho antes, e só pede confirmação se não deu. */
const leave: CanDeactivateFn<EditorPage> = (page) => page.canLeave();

/** Cada tipo do Mundo tem a página do grupo (`npcs`) e a de cada item, pela posição (`npcs/2`). */
const WORLD: Routes = SECTIONS.filter((s) => s.part === 'mundo').flatMap(({ path, kind }) => [
  { path, component: GroupPage, data: { kind } },
  { path: `${path}/:posicao`, component: ItemPage, data: { kind } },
]);

/**
 * O roteiro de uma campanha, dentro do quadro com a barra lateral (`layout/campaign-shell`): o que está aberto é a página
 * filha, e o índice é da página do editor. O id da campanha (ou `nova`) vem da rota de fora, `/c/:campaignId/roteiro`.
 */
export const EDITOR_ROUTES: Routes = [
  {
    path: '',
    title: 'Roteiro',
    component: EditorPage,
    canDeactivate: [leave],
    children: [
      { path: '', pathMatch: 'full', component: ItemPage },
      ...WORLD,
      { path: 'recursos', component: GroupPage, data: { kind: 'resource' } },
      { path: 'recursos/:posicao', component: ItemPage, data: { kind: 'resource' } },
      { path: 'ficha', component: SheetSection },
      { path: 'ficha/:posicao', component: ItemPage, data: { kind: 'sheet' } },
      { path: 'regras', component: RulesSection },
      { path: 'regras/:posicao', component: ItemPage, data: { kind: 'rule' } },
      { path: 'acoes', component: ActionsSection },
      { path: 'acoes/:posicao', component: ItemPage, data: { kind: 'action' } },
      { path: 'previa', component: PreviewSection },
    ],
  },
];
