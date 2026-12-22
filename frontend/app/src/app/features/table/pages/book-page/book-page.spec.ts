import type { BookView, EventsView, TableView } from '@contract/api_responses';
import {
  TABLE_ID,
  campaignView,
  hostCampaign,
  hostState,
  rulesView,
  tableView,
} from '../../../../testing/fixtures';
import { setup } from '../../../../testing/setup';
import { allByRole, byRole } from '../../../../testing/query';
import { semanticProblems } from '../../../../testing/semantics';

const eventsView = (revision: number): EventsView => ({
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
const bookView = (over: Partial<BookView> = {}): BookView => ({
  locations: [{ id: 'vila', name: 'Vila', description: 'Casas de pedra.', current: true }],
  npcs: [
    {
      id: 'ferreiro',
      name: 'Bram',
      description: 'Braços grossos.',
      here: true,
      hostile: false,
      fallen: false,
    },
  ],
  beats: [],
  facts: [],
  lore: [{ id: 'queda', title: 'A queda', text: 'O reino caiu.\nEm silêncio.' }],
  ...over,
});

async function open(
  table: TableView = tableView({ you: 'p2' }),
  role: 'player' | 'host' = 'player',
) {
  const app = await setup(`/mesa/${TABLE_ID}/livro`);
  app.session.save(TABLE_ID, {
    token: 'tk',
    playerId: table.you ?? 'p2',
    role,
    title: 'x',
    savedAt: 1,
  });
  app.http.expectOne(`/tables/${TABLE_ID}`).flush(table);
  app.http.expectOne(`/tables/${TABLE_ID}/rules`).flush(rulesView());
  app.http
    .expectOne(`/tables/${TABLE_ID}/campaign`)
    .flush(role === 'host' ? hostCampaign : campaignView());
  await app.settle();
  return app;
}

describe('Página do Livro', () => {
  it('a tela tem estrutura semântica: main, um h1, títulos em ordem e nome em tudo que se opera', async () => {
    const app = await open();
    app.http.match((r) => r.url.endsWith('/events')).forEach((r) => r.flush(eventsView(3)));
    app.http.expectOne(`/tables/${TABLE_ID}/book`).flush(bookView());
    await app.settle();
    expect(semanticProblems(app.root())).toEqual([]);
  });

  it('o jogador lê o Livro do grupo em tela cheia, com título e volta à mesa', async () => {
    const app = await open();
    app.http.match((r) => r.url.endsWith('/events')).forEach((r) => r.flush(eventsView(3)));
    app.http.expectOne(`/tables/${TABLE_ID}/book`).flush(bookView());
    await app.settle();
    const root = app.root();
    expect(root.querySelector('h1')?.textContent).toContain('Livro');
    expect(byRole(root, 'link', 'Voltar à mesa')?.getAttribute('href')).toBe(`/mesa/${TABLE_ID}`);
    expect(root.textContent).toContain('Bram');
    const tab = allByRole(byRole(root, 'group', 'Partes do Livro') as HTMLElement, 'button').map(
      (t) => t.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(tab).toContain('Crônica (1)');
    // o Livro não tem outro título "Livro" dentro dele
    expect(root.querySelectorAll('h2').length).toBe(0);
    // os filtros de NPC (caídos e hostis) são do anfitrião: o jogador não os ganha
    expect(byRole(root, 'button', 'Só os caídos')).toBeNull();
  });

  it('com falha na leitura mostra o motivo e "Tentar de novo" lê outra vez', async () => {
    const app = await open();
    app.http.match((r) => r.url.endsWith('/events')).forEach((r) => r.flush(eventsView(3)));
    app.http
      .expectOne(`/tables/${TABLE_ID}/book`)
      .flush(
        { error: { code: 'x', message: 'O servidor falhou.' } },
        { status: 500, statusText: 'x' },
      );
    await app.settle();
    expect(app.root().textContent).toContain('O servidor falhou.');
    const retry = Array.from(app.root().querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Tentar de novo'),
    ) as HTMLButtonElement;
    retry.click();
    await app.settle();
    app.http.expectOne(`/tables/${TABLE_ID}/book`).flush(bookView());
    await app.settle();
    expect(app.root().textContent).toContain('Bram');
  });

  it('o anfitrião lê o Livro da campanha inteira, sem pedir o Livro do grupo', async () => {
    const app = await open(tableView({ role: 'host', you: 'p1', state: hostState() }), 'host');
    app.http.match((r) => r.url.endsWith('/events')).forEach((r) => r.flush(eventsView(3)));
    await app.settle();
    app.http.expectNone(`/tables/${TABLE_ID}/book`);
    expect(app.root().querySelector('h1')?.textContent).toContain('Livro');
    expect(app.root().textContent).toContain('notas privadas');
  });

  it('o título "Livro" é um só do carregamento ao fim, para o foco não se perder', async () => {
    const app = await open();
    const before = app.root().querySelector('h1');
    app.http.match((r) => r.url.endsWith('/events')).forEach((r) => r.flush(eventsView(3)));
    app.http.expectOne(`/tables/${TABLE_ID}/book`).flush(bookView());
    await app.settle();
    expect(app.root().querySelectorAll('h1').length).toBe(1);
    expect(app.root().querySelector('h1')).toBe(before);
  });

  it('com a mesa andando relê o Livro; se a releitura falha, avisa que pode estar velho', async () => {
    const app = await open();
    const events = app.http.match((r) => r.url.endsWith('/events'));
    events.forEach((r) => r.flush(eventsView(3)));
    app.http.expectOne(`/tables/${TABLE_ID}/book`).flush(bookView());
    await app.settle();
    app.http
      .expectOne((r) => r.url === `/tables/${TABLE_ID}/events` && r.params.get('wait') === '20')
      .flush(eventsView(4));
    await app.settle();
    app.http.expectOne(`/tables/${TABLE_ID}`).flush(tableView({ you: 'p2', revision: 4 }));
    app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView());
    await app.settle();
    app.http
      .expectOne(`/tables/${TABLE_ID}/book`)
      .flush({ error: { code: 'x', message: 'Falhou.' } }, { status: 500, statusText: 'x' });
    await app.settle();
    expect(app.root().textContent).toContain('pode estar velho');
    expect(app.root().textContent).toContain('Bram');
  });
});
