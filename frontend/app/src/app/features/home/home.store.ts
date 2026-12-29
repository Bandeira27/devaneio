import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { CampaignSummary } from '@contract/api_responses';
import { CampaignCatalog, type CatalogState } from '@core/catalog/campaign-catalog';
import { DraftCatalog } from '@core/catalog/draft-catalog';
import { SessionStore } from '@core/session/session-store';
import { parseInvite } from '@shared/game/invite';

/** Uma campanha da lista, com as mesas dela neste aparelho. */
export interface CampaignCard extends CampaignSummary {
  /** Quantas mesas desta campanha estão guardadas neste aparelho. */
  tables: number;
}

/** Estado da tela inicial: as campanhas em cards, a mesa mais recente para continuar e entrar por link de convite. */
@Injectable()
export class HomeStore {
  private readonly catalog = inject(CampaignCatalog);
  private readonly saved = inject(DraftCatalog);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);

  /** Pronta só com os rascunhos lidos (ou a falha deles): chegando depois, eles empurrariam as campanhas para baixo. */
  readonly state = computed<CatalogState>(() =>
    this.catalog.state() === 'ready' && !this.draftsSettled() ? 'loading' : this.catalog.state(),
  );
  /** Os rascunhos de campanha, o mais recente primeiro; só onde o editor atende. */
  readonly drafts = this.saved.drafts;
  readonly draftsError = this.saved.error;
  private readonly draftsSettled = signal(false);
  readonly loadError = this.catalog.loadError;
  /** O editor de campanhas atende este navegador (o da máquina do servidor)? Sem ele, a lista não oferece "Nova campanha". */
  readonly editorAvailable = this.catalog.editorAvailable;

  /** As campanhas, cada uma com quantas mesas guardadas tem. As mesas antigas (sem o id) casam pelo título. */
  readonly cards = computed<CampaignCard[]>(() => {
    const saved = this.session.list();
    return this.catalog.campaigns().map((campaign) => ({
      ...campaign,
      tables: saved.filter(
        (table) =>
          table.campaignId === campaign.id ||
          (table.campaignId === undefined && table.title === campaign.title),
      ).length,
    }));
  });

  /** A mesa guardada mais recente, para "Continuar de onde parou". */
  readonly latest = computed(() => this.session.list()[0] ?? null);

  readonly inviteText = signal('');
  readonly inviteError = signal('');

  setInviteText(value: string): void {
    this.inviteText.set(value);
    this.inviteError.set('');
  }

  async load(): Promise<void> {
    // A barra lateral já pergunta ao abrir o app: a primeira visita se junta a essa pergunta; as seguintes releem.
    await (this.catalog.state() === 'ready' ? this.catalog.load() : this.catalog.ensure());
    if (this.editorAvailable()) {
      await this.loadDrafts();
    }
    this.draftsSettled.set(true);
  }

  loadDrafts(): Promise<void> {
    return this.saved.load();
  }

  /** Tira da lista um rascunho que foi apagado. */
  dropDraft(id: string): void {
    this.saved.drop(id);
  }

  async openInvite(): Promise<void> {
    const invite = parseInvite(this.inviteText());
    if (invite === null) {
      this.inviteError.set('Isso não parece um link de convite.');
      return;
    }
    this.inviteError.set('');
    await this.router.navigate(['/entrar', invite.tableId, invite.code]);
  }
}
