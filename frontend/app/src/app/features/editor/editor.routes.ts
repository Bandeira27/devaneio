import { Routes } from '@angular/router';
import type { CanDeactivateFn } from '@angular/router';
import { EditorPage } from './pages/edit-page/edit-page';
import { ActionSection } from './sections/action-section';
import { ActionsSection } from './sections/actions-section';
import { BeatsSection } from './sections/beats-section';
import { FactionsSection } from './sections/factions-section';
import { FactsSection } from './sections/facts-section';
import { LocationsSection } from './sections/locations-section';
import { LoreSection } from './sections/lore-section';
import { NpcsSection } from './sections/npcs-section';
import { OverviewSection } from './sections/overview-section';
import { PreviewSection } from './sections/preview-section';
import { ResourcesSection } from './sections/resources-section';
import { RuleSection } from './sections/rule-section';
import { RulesSection } from './sections/rules-section';
import { SheetSection } from './sections/sheet-section';

/** Sair da edição com alterações não gravadas pede confirmação. */
const leave: CanDeactivateFn<EditorPage> = (page) => page.canLeave();

/**
 * O roteiro de uma campanha, dentro do quadro com a barra lateral (`layout/campaign-shell`): as seções são páginas filhas
 * e o menu delas é a própria barra. O id da campanha (ou `nova`) vem da rota de fora, `/c/:campaignId/roteiro`.
 */
export const EDITOR_ROUTES: Routes = [
  {
    path: '',
    title: 'Roteiro',
    component: EditorPage,
    canDeactivate: [leave],
    children: [
      { path: '', pathMatch: 'full', component: OverviewSection },
      { path: 'locais', component: LocationsSection },
      { path: 'npcs', component: NpcsSection },
      { path: 'faccoes', component: FactionsSection },
      { path: 'marcos', component: BeatsSection },
      { path: 'fatos', component: FactsSection },
      { path: 'cronica', component: LoreSection },
      { path: 'recursos', component: ResourcesSection },
      { path: 'ficha', component: SheetSection },
      { path: 'regras', component: RulesSection },
      { path: 'regras/:posicao', component: RuleSection },
      { path: 'acoes', component: ActionsSection },
      { path: 'acoes/:posicao', component: ActionSection },
      { path: 'previa', component: PreviewSection },
    ],
  },
];
