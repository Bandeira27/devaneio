import { Injectable, computed, inject, signal } from '@angular/core';
import type { MyTable } from '@contract/api_responses';
import { ApiFailure } from '../api/api-failure';
import { StoredTable, TABLE_ID } from './session-entry';
import { SESSION_STORAGE, readTables, writeTables } from './session-storage';

export type { StoredRole, StoredTable } from './session-entry';
export { SESSION_STORAGE, STORAGE_KEY } from './session-storage';

export const MAX_TABLES = 20;

/**
 * As mesas em que este navegador entrou (token, `player_id`, papel). O token só viaja no cabeçalho
 * `Authorization`; fica no `localStorage`, que um XSS leria (risco aceito, rule 05 item 24). Tudo que
 * volta do armazenamento é validado, e sem armazenamento a sessão vive só na memória da aba.
 */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly storage = inject(SESSION_STORAGE);
  private readonly tables = signal<Record<string, StoredTable>>(readTables(this.storage));

  /** Mesas guardadas, da mais recente para a mais antiga. */
  readonly list = computed(() =>
    Object.entries(this.tables())
      .map(([tableId, entry]) => ({ tableId, ...entry }))
      .sort((a, b) => b.savedAt - a.savedAt),
  );

  get(tableId: string): StoredTable | null {
    return this.tables()[tableId] ?? null;
  }

  tokenOf(tableId: string): string | null {
    return this.get(tableId)?.token ?? null;
  }

  /**
   * A mesa se abre pela conta (cookie) e não por um token de convidado guardado aqui. Vale também quando o navegador não
   * guardou a mesa (alguém abriu o endereço direto, já logado): sem token e sem cookie a mesa nem carrega.
   */
  usesAccount(tableId: string): boolean {
    return this.tokenOf(tableId) === null;
  }

  save(tableId: string, entry: StoredTable): void {
    if (!TABLE_ID.test(tableId)) {
      return;
    }
    const next = { ...this.tables(), [tableId]: entry };
    const keep = Object.entries(next)
      .sort(([, a], [, b]) => b.savedAt - a.savedAt)
      .slice(0, MAX_TABLES);
    this.commit(Object.fromEntries(keep));
  }

  /** Guarda uma mesa da conta (sem token: ela abre pelo cookie) para o app poder abri-la neste navegador. */
  saveAccountSeat(table: MyTable): void {
    this.save(table.table_id, {
      token: null,
      playerId: table.player_id,
      role: table.role,
      title: table.title,
      ...(table.campaign_id === null ? {} : { campaignId: table.campaign_id }),
      savedAt: Date.now(),
    });
  }

  /** Anota de que campanha é a mesa (as mesas guardadas antes disso não sabiam); não muda mais nada nem a ordem da lista. */
  tag(tableId: string, campaignId: string): void {
    const entry = this.tables()[tableId];
    if (entry === undefined || entry.campaignId === campaignId) {
      return;
    }
    this.commit({ ...this.tables(), [tableId]: { ...entry, campaignId } });
  }

  forget(tableId: string): void {
    this.commit(Object.fromEntries(Object.entries(this.tables()).filter(([id]) => id !== tableId)));
  }

  /** Esquece a mesa se o servidor disse que o token não vale mais (401) ou que a mesa sumiu (404). */
  forgetIfLost(tableId: string, error: unknown): void {
    if (error instanceof ApiFailure && (error.status === 401 || error.status === 404)) {
      this.forget(tableId);
    }
  }

  private commit(tables: Record<string, StoredTable>): void {
    this.tables.set(tables);
    writeTables(this.storage, tables);
  }
}
