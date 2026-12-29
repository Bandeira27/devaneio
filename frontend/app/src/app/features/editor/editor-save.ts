import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { SaveRequest } from '@contract/api_requests';
import type { Campaign, EditorCampaign } from '@contract/api_responses';
import { ApiClient } from '@core/api/api-client';
import { ApiFailure, messageOf } from '@core/api/api-failure';
import { CampaignCatalog } from '@core/catalog/campaign-catalog';
import { CreatedCampaign } from '@core/catalog/created-campaign';

/** Como terminou: finalizada, a campanha já é outra, o rascunho já é outro, ou uma falha com a mensagem em `error`. */
export type SaveOutcome = 'done' | 'overtaken' | 'changed' | 'failed';

/**
 * Finalizar a campanha do editor no servidor: cria ou regrava, avisa o catálogo e, na primeira gravação, troca o `nova` do
 * endereço pelo id verdadeiro sem recomeçar a tela. Não conhece o estado da edição: quem chama diz o que gravar e aplica
 * o resultado (`onSaved`), que roda antes da navegação para o estado já estar em dia quando o endereço mudar.
 */
@Injectable()
export class EditorSave {
  private readonly api = inject(ApiClient);
  private readonly catalog = inject(CampaignCatalog);
  private readonly created = inject(CreatedCampaign);
  private readonly router = inject(Router);
  private navigating = false;

  /** Há uma gravação em andamento? */
  readonly saving = signal(false);
  /** O que deu errado na última gravação, em palavras do jogo; vazio se deu certo. */
  readonly error = signal('');

  /** A navegação que acompanha a gravação (para o endereço da campanha nova) não pede confirmação de descarte. */
  get navigatingAfterSave(): boolean {
    return this.navigating;
  }

  /**
   * Finaliza (cria se `savedId` é `null`, senão regrava). `from` diz de que versão e de que rascunho a tela partiu. As recusas por
   * outra aba (`overtaken`, `changed`) não viram `error`: quem chama pergunta o que fazer.
   */
  async save(
    campaign: Campaign,
    savedId: string | null,
    from: Omit<SaveRequest, 'campaign'>,
    onSaved: (result: EditorCampaign) => void,
  ): Promise<SaveOutcome> {
    this.saving.set(true);
    this.error.set('');
    try {
      const result =
        savedId === null
          ? await firstValueFrom(this.api.editorCreate(campaign, from.draft ?? null))
          : await firstValueFrom(this.api.editorUpdate(savedId, campaign, from));
      void this.catalog.load(); // o catálogo de campanhas (título, novidade) acompanha o que foi gravado
      onSaved(result);
      if (savedId === null) {
        await this.followToCreated(result.id);
      }
      return 'done';
    } catch (error) {
      const code = error instanceof ApiFailure ? error.code : '';
      if (code === 'campaign_overtaken') {
        return 'overtaken';
      }
      if (code === 'draft_changed') {
        return 'changed';
      }
      this.error.set(messageOf(error));
      return 'failed';
    } finally {
      this.saving.set(false);
    }
  }

  /** Troca o `nova` do endereço pelo id gravado; a tela segue a mesma, só o endereço muda. */
  private async followToCreated(id: string): Promise<void> {
    const section = this.router.url.split('?')[0]?.split('/').slice(4) ?? []; // o que vem depois de /c/<id>/roteiro
    this.navigating = true;
    this.created.announce(id);
    try {
      await this.router.navigate(['/c', id, 'roteiro', ...section], { replaceUrl: true });
    } finally {
      this.created.clear();
      this.navigating = false;
    }
  }
}
