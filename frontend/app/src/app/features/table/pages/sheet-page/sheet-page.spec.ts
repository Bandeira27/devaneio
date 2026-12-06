import type { EventsView, TableView } from '@contract/api_responses';
import { TABLE_ID, campaignView, rulesView, tableView } from '../../../../testing/fixtures';
import { setup } from '../../../../testing/setup';

const eventsView = (revision: number): EventsView => ({
  revision,
  events: [],
  talk: [],
  talk_seq: 0,
  chat: [],
  chat_seq: 0,
});

/** Uma mesa em que Bia (p2) já tem o personagem Dara. */
function withCharacter(): TableView {
  const table = tableView();
  table.players = table.players.map((p) => (p.id === 'p2' ? { ...p, character_ids: ['dara'] } : p));
  table.state = {
    ...table.state,
    characters: {
      dara: {
        id: 'dara',
        name: 'Dara',
        attributes: { FOR: 3, AGI: 2 },
        hp: 6,
        max_hp: 8,
        resources: {},
        inventory: ['espada'],
        sheet: {},
      },
    },
  };
  return table;
}

async function open(table: TableView) {
  const app = await setup(`/mesa/${TABLE_ID}/ficha`);
  app.session.save(TABLE_ID, {
    token: 'tk',
    playerId: 'p2',
    role: 'player',
    title: 'x',
    savedAt: 1,
  });
  app.http.expectOne(`/tables/${TABLE_ID}`).flush(table);
  app.http.expectOne(`/tables/${TABLE_ID}/rules`).flush(rulesView());
  app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView());
  await app.settle();
  if (table.players.some((p) => p.id === 'p2' && p.character_ids.length > 0)) {
    app.http.match((r) => r.url.endsWith('/events')).forEach((r) => r.flush(eventsView(3)));
    await app.settle();
  }
  return app;
}

describe('Ficha do personagem', () => {
  it('mostra o nome, a vida e os atributos de quem já tem personagem, com volta à mesa', async () => {
    const { root } = await open(withCharacter());
    expect(root().querySelector('h1')?.textContent).toContain('Dara');
    expect(root().querySelector('a.dv-back')?.getAttribute('href')).toBe(`/mesa/${TABLE_ID}`);
    const text = root().textContent ?? '';
    expect(text).toContain('Força');
    expect(text).toContain('3');
  });

  it('sem personagem leva à criação, que é onde ele nasce', async () => {
    const { router } = await open(tableView());
    await vi.waitFor(() => expect(router.url).toBe(`/mesa/${TABLE_ID}/personagem`));
  });
});
