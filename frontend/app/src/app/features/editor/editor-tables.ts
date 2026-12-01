import { Injectable, inject, signal } from '@angular/core';
import type { EditorTable } from '@contract/api_responses';
import { ServerTables } from '@core/tables/server-tables';

/**
 * As mesas do servidor que travam uma campanha no editor. O editor só as conta e aponta para a página Mesas, onde se
 * abre, arquiva ou assume o lugar de anfitrião. Cada editor tem o seu.
 */
@Injectable()
export class EditorTables {
  private readonly serverTables = inject(ServerTables);

  /** As mesas que travam a campanha (só enquanto ela não pode ser regravada). */
  readonly list = signal<EditorTable[]>([]);

  /** Relê as mesas que travam a campanha, ou esvazia a lista se ela é nova ou pode ser regravada. */
  async load(campaignId: string | null, writable: boolean): Promise<void> {
    this.list.set(
      campaignId !== null && !writable ? ((await this.serverTables.list(campaignId)) ?? []) : [],
    );
  }
}
