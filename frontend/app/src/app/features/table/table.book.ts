import { signal } from '@angular/core';
import type { BookView } from '@contract/api_responses';
import { firstValueFrom } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { messageOf } from '@core/api/api-failure';
import type { LoadState } from '@shared/game/load-state';

/**
 * O Livro do grupo (`GET /tables/{id}/book`), lido só enquanto o painel está aberto e relido quando a mesa anda:
 * quem joga não paga uma leitura a cada revisão com o Livro fechado. Duas leituras em voo não se atropelam: só vale
 * a mais nova.
 */
export class TableBook {
  /** O Livro como o servidor o devolveu, ou `null` até a primeira leitura. */
  readonly view = signal<BookView | null>(null);
  readonly state = signal<LoadState>('loading');
  readonly error = signal('');

  private latest = 0;

  constructor(
    private readonly api: ApiClient,
    private readonly tableId: () => string,
  ) {}

  /** Lê o Livro agora. A resposta de uma leitura que já ficou para trás é descartada. */
  async load(): Promise<void> {
    const mine = ++this.latest;
    if (this.view() === null) {
      this.state.set('loading');
    }
    try {
      const view = await firstValueFrom(this.api.book(this.tableId()));
      if (mine === this.latest) {
        this.view.set(view);
        this.error.set('');
        this.state.set('ready');
      }
    } catch (error) {
      if (mine === this.latest) {
        this.error.set(messageOf(error));
        this.state.set('failed');
      }
    }
  }
}
