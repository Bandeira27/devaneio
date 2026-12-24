import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { AccountStore } from '@core/account/account-store';
import { CampaignCatalog } from '@core/catalog/campaign-catalog';
import { SessionStore } from '@core/session/session-store';
import { filter, map } from 'rxjs';
import { inEditor } from './campaign-parts';
import { buildSidebar } from './sidebar-nav';

/**
 * O que a barra lateral mostra agora: junta o endereço da página, o catálogo de campanhas e as mesas guardadas neste
 * navegador no modelo de `buildSidebar`. A barra do computador e a folha do celular leem daqui, para mostrarem o mesmo.
 */
@Injectable({ providedIn: 'root' })
export class SidebarContent {
  private readonly catalog = inject(CampaignCatalog);
  private readonly sessions = inject(SessionStore);
  private readonly account = inject(AccountStore);
  private readonly router = inject(Router);
  /** O endereço da página, atualizado a cada navegação. */
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  /** A tela aberta é o editor, que precisa da largura toda. */
  readonly tight = computed(() => inEditor(this.url()));

  readonly model = computed(() => {
    const latest = this.sessions.list()[0];
    return buildSidebar({
      url: this.url(),
      campaigns: this.catalog.campaigns(),
      editorAvailable: this.catalog.editorAvailable(),
      latestTable: latest ? { tableId: latest.tableId, title: latest.title } : null,
      tableRole: (tableId) => this.sessions.get(tableId)?.role ?? null,
      accountSignedIn: this.account.signedIn(),
    });
  });
}
