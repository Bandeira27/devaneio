import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { DraftSummary } from '@contract/api_responses';
import { ApiClient } from '@core/api/api-client';
import { messageOf } from '@core/api/api-failure';

/**
 * Os rascunhos de campanha guardados no servidor, o mais recente primeiro: a tela Rascunhos os lista, a barra lateral os conta e o
 * editor avisa quando salva ou tira um, para os dois acompanharem sem perguntar de novo. Só faz sentido onde o editor atende:
 * quem pergunta confere isso antes.
 */
@Injectable({ providedIn: 'root' })
export class DraftCatalog {
  private readonly api = inject(ApiClient);
  private pending: Promise<void> | null = null;
  private known = false;

  readonly drafts = signal<readonly DraftSummary[]>([]);
  /** Por que a última leitura falhou, ou vazio. */
  readonly error = signal('');

  /** Lê de novo; chamadas durante uma leitura a dividem. */
  load(): Promise<void> {
    this.pending ??= this.fetch().finally(() => (this.pending = null));
    return this.pending;
  }

  /** Lê só se ainda não leu nenhuma vez. */
  ensure(): Promise<void> {
    return this.known ? Promise.resolve() : this.load();
  }

  /** O rascunho que acabou de ser salvo: passa à frente dos outros. */
  put(draft: DraftSummary): void {
    this.drafts.update((drafts) => [draft, ...drafts.filter((one) => one.id !== draft.id)]);
  }

  /** O rascunho que deixou de existir (apagado, ou finalizado). */
  drop(id: string): void {
    this.drafts.update((drafts) => drafts.filter((one) => one.id !== id));
  }

  private async fetch(): Promise<void> {
    this.error.set('');
    try {
      this.drafts.set(await firstValueFrom(this.api.editorDrafts()));
      this.known = true;
    } catch (error) {
      this.error.set(messageOf(error));
    }
  }
}
