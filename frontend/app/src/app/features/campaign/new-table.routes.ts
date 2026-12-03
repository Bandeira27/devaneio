import { Routes } from '@angular/router';
import { NewTablePage } from './pages/new-table-page/new-table-page';

/** Criar uma mesa: uma tela do caminho de entrada, em tela cheia (fora do quadro da campanha; a barra lateral do app segue à vista). */
export const NEW_TABLE_ROUTES: Routes = [{ path: '', component: NewTablePage }];
