import { Routes } from '@angular/router';
import { BookPage } from './pages/book-page/book-page';
import { HostRedirect } from './pages/host-redirect/host-redirect';
import { SheetPage } from './pages/sheet-page/sheet-page';
import { TableFrame } from './pages/table-frame/table-frame';
import { TablePage } from './pages/table-page/table-page';

/** A mesa, a página do Livro, a da ficha e a rota antiga do painel dividem o `TableStore` do quadro (`TableFrame`). */
export const TABLE_ROUTES: Routes = [
  {
    path: '',
    component: TableFrame,
    children: [
      { path: '', pathMatch: 'full', component: TablePage },
      { path: 'livro', title: 'Livro', component: BookPage },
      { path: 'ficha', title: 'Seu personagem', component: SheetPage },
      { path: 'anfitriao', component: HostRedirect },
    ],
  },
];
