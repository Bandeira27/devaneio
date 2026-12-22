import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { EventsView } from '@contract/api_responses';
import { apiInterceptor } from '@core/api/api.interceptor';
import { LiveFeed, type LiveEnv } from '@core/live/live-feed';
import { TableLive } from '@core/live/table-live';
import { SESSION_STORAGE } from '@core/session/session-storage';
import { TABLE_ID, campaignView, rulesView, tableView } from '../../testing/fixtures';
import { ManualRevealClock, MemoryStorage } from '../../testing/setup';
import { REVEAL_CLOCK } from './table.reveal';
import { TableStore } from './table.store';

const events = (revision: number): EventsView => ({
  revision,
  events: [],
  talk: [],
  talk_seq: 0,
  chat: [],
  chat_seq: 0,
  speaking: null,
  draft: null,
  draft_seq: 0,
});

/**
 * Um fluxo ao vivo cuja primeira leitura volta na hora: a mesa e o fluxo ficam prontos no mesmo ciclo, antes de qualquer
 * efeito rodar (como numa rede rápida, ou na tela montada de um story). A leitura seguinte (o long-poll) nunca volta.
 */
function instantLive(revision: number): TableLive {
  let first = true;
  const env: LiveEnv = {
    fetchEvents: () => {
      if (first) {
        first = false;
        return Promise.resolve(events(revision));
      }
      return new Promise<EventsView>(() => undefined);
    },
    sleep: () => new Promise<void>(() => undefined),
    random: () => 0,
    now: () => 0,
    hidden: () => false,
    whenVisible: () => Promise.resolve(),
  };
  return { open: (_id: string, start: number) => new LiveFeed(env, start) } as TableLive;
}

async function openStore(status: 'lost' | 'active'): Promise<TableStore> {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withInterceptors([apiInterceptor])),
      provideHttpClientTesting(),
      { provide: SESSION_STORAGE, useValue: new MemoryStorage() },
      { provide: REVEAL_CLOCK, useValue: new ManualRevealClock() },
      { provide: TableLive, useValue: instantLive(4) },
      TableStore,
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  const store = TestBed.inject(TableStore);
  store.tableId.set(TABLE_ID);
  const loading = store.load();
  http.expectOne(`/tables/${TABLE_ID}`).flush(tableView({ status, revision: 4 }));
  http.expectOne(`/tables/${TABLE_ID}/rules`).flush(rulesView());
  http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView());
  await loading;
  await new Promise((resolve) => setTimeout(resolve)); // o fluxo ao vivo responde antes de qualquer efeito rodar
  TestBed.tick();
  return store;
}

describe('TableStore: a derrota que já chega pronta', () => {
  it('mesa perdida e histórico no mesmo ciclo: sem caveira a caminho, o cartão não fica preso', async () => {
    const store = await openStore('lost');
    expect(store.liveStatus()).toBe('live');
    expect(store.table()?.status).toBe('lost');
    expect(store.fall()).toBeNull(); // a tela já nasceu perdida: não há transição para encenar
    expect(store.defeatHeld()).toBe(false);
  });

  it('mesa em andamento não segura cartão nenhum', async () => {
    const store = await openStore('active');
    expect(store.defeatHeld()).toBe(false);
  });
});
