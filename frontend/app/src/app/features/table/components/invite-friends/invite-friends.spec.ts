import type { TableInviteView } from '@contract/api_responses';
import {
  TABLE_ID,
  campaignView,
  hostCampaign,
  hostState,
  rulesView,
  tableView,
} from '../../../../testing/fixtures';
import { setup } from '../../../../testing/setup';

const CAIO = { id: 'u2', handle: 'caio', display_name: 'Caio' };
const DORA = { id: 'u3', handle: 'dora', display_name: 'Dora' };
const PENDING_DORA: TableInviteView = {
  account_id: 'u3',
  handle: 'dora',
  display_name: 'Dora',
  created_at: 1,
};
const NO_FRIENDS = { friends: [], incoming: [], outgoing: [] };
const INVITES = `/tables/${TABLE_ID}/invites`;

type App = Awaited<ReturnType<typeof setup>>;

function failure(code: string, status: number) {
  return [{ error: { code, message: 'm' } }, { status, statusText: 'erro' }] as const;
}

/** A sala de espera do anfitrião; `token: null` é o anfitrião que está na mesa com a conta. */
async function lobby(options: {
  token: string | null;
  friends?: object;
  pending?: TableInviteView[];
}): Promise<App> {
  const app = await setup(`/mesa/${TABLE_ID}`);
  const view = tableView({
    role: 'host',
    you: 'p1',
    phase: 'lobby',
    players: [{ id: 'p1', name: 'Ana', role: 'host', character_ids: [] }],
  });
  view.state = hostState() as typeof view.state;
  app.session.save(TABLE_ID, {
    token: options.token,
    playerId: 'p1',
    role: 'host',
    title: 'x',
    savedAt: 1,
  });
  app.http.expectOne(`/tables/${TABLE_ID}`).flush(view);
  app.http.expectOne(`/tables/${TABLE_ID}/rules`).flush(rulesView());
  app.http
    .expectOne(`/tables/${TABLE_ID}/campaign`)
    .flush(view.role === 'host' ? hostCampaign : campaignView());
  await app.settle();
  app.http
    .match((r) => r.url === `/tables/${TABLE_ID}/events`)
    .forEach(
      (r) =>
        !r.cancelled &&
        r.flush({
          revision: 3,
          events: [],
          talk: [],
          talk_seq: 0,
          chat: [],
          chat_seq: 0,
          speaking: null,
        }),
    );
  if (options.token === null) {
    app.http.expectOne('/accounts/me/friends').flush(options.friends ?? NO_FRIENDS);
    app.http.expectOne(INVITES).flush(options.pending ?? []);
  }
  await app.settle();
  return app;
}

function button(app: App, text: string): HTMLButtonElement {
  const found = Array.from(app.root().querySelectorAll('button')).find((b) =>
    b.textContent?.includes(text),
  );
  if (found === undefined) {
    throw new Error(`botão não achado: ${text}`);
  }
  return found;
}

describe('Convidar um amigo na sala', () => {
  it('quem aceitou o convite sai da lista na releitura, em vez de voltar a ser convidável', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const app = await lobby({
        token: null,
        friends: { friends: [DORA], incoming: [], outgoing: [] },
        pending: [PENDING_DORA],
      });
      await vi.advanceTimersByTimeAsync(4100);
      app.http.expectOne(INVITES).flush([]); // Dora aceitou: já não está pendente
      await app.settle();
      expect(app.root().querySelector('[aria-label="Convidar Dora para a mesa"]')).toBeNull();
      expect(app.root().textContent).toContain('Todos os seus amigos já estão na mesa');
    } finally {
      vi.useRealTimers();
    }
  });

  it('o anfitrião sem conta vê só o caminho para a conta, sem chamar o servidor', async () => {
    const app = await lobby({ token: 'tk' });
    expect(app.root().querySelector('dv-invite-friends')).toBeNull();
    expect(app.root().textContent).toContain('guarde esta mesa nela');
    app.http.expectNone('/accounts/me/friends');
  });

  it('sem amigos explica como tê-los, com o caminho para a conta', async () => {
    const app = await lobby({ token: null });
    expect(app.root().textContent).toContain('Você ainda não tem amigos na conta');
    expect(app.root().querySelector('#sala-amigos ~ p a')?.getAttribute('href')).toContain(
      '/conta',
    );
  });

  it('lista os amigos sem convite e os pendentes com cancelar', async () => {
    const app = await lobby({
      token: null,
      friends: { friends: [CAIO, DORA], incoming: [], outgoing: [] },
      pending: [PENDING_DORA],
    });
    expect(app.root().querySelector('[aria-label="Convidar Caio para a mesa"]')).not.toBeNull();
    expect(app.root().querySelector('[aria-label="Convidar Dora para a mesa"]')).toBeNull();
    expect(app.root().querySelector('[aria-label="Cancelar convite a Dora"]')).not.toBeNull();
  });

  it('convida um amigo: ele passa a pendente e o foco volta ao título', async () => {
    const app = await lobby({
      token: null,
      friends: { friends: [CAIO], incoming: [], outgoing: [] },
    });
    button(app, 'Convidar').click();
    await app.settle();
    const post = app.http.expectOne(INVITES);
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({ account_id: 'u2' });
    post.flush([{ account_id: 'u2', handle: 'caio', display_name: 'Caio', created_at: 2 }]);
    await app.settle();
    expect(app.root().querySelector('[aria-label="Cancelar convite a Caio"]')).not.toBeNull();
    expect(app.root().textContent).toContain(
      'Todos os seus amigos já estão na mesa ou foram convidados',
    );
    expect(document.activeElement?.id).toBe('sala-amigos');
  });

  it('cancela um convite pendente e o amigo volta à lista', async () => {
    const app = await lobby({
      token: null,
      friends: { friends: [DORA], incoming: [], outgoing: [] },
      pending: [PENDING_DORA],
    });
    button(app, 'Cancelar convite').click();
    await app.settle();
    const del = app.http.expectOne(`${INVITES}/u3`);
    expect(del.request.method).toBe('DELETE');
    del.flush([]);
    await app.settle();
    expect(app.root().querySelector('[aria-label="Convidar Dora para a mesa"]')).not.toBeNull();
  });

  it('quem o servidor diz que já está na mesa sai da lista, com o motivo', async () => {
    const app = await lobby({
      token: null,
      friends: { friends: [CAIO, DORA], incoming: [], outgoing: [] },
    });
    button(app, 'Convidar').click();
    await app.settle();
    app.http.expectOne(INVITES).flush(...failure('already_seated', 409));
    await app.settle();
    expect(app.root().textContent).toContain('Essa pessoa já está na mesa');
    expect(app.root().querySelector('[aria-label="Convidar Caio para a mesa"]')).toBeNull();
    expect(app.root().querySelector('[aria-label="Convidar Dora para a mesa"]')).not.toBeNull();
  });

  it('a leitura que falha deixa tentar de novo', async () => {
    const app = await setup(`/mesa/${TABLE_ID}`);
    // reaproveita a sala: abre como anfitrião com conta e responde a leitura com erro
    const view = tableView({ role: 'host', you: 'p1', phase: 'lobby' });
    view.state = hostState() as typeof view.state;
    app.session.save(TABLE_ID, {
      token: null,
      playerId: 'p1',
      role: 'host',
      title: 'x',
      savedAt: 1,
    });
    app.http.expectOne(`/tables/${TABLE_ID}`).flush(view);
    app.http.expectOne(`/tables/${TABLE_ID}/rules`).flush(rulesView());
    app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(hostCampaign);
    await app.settle();
    app.http
      .match((r) => r.url === `/tables/${TABLE_ID}/events`)
      .forEach(
        (r) =>
          !r.cancelled &&
          r.flush({
            revision: 3,
            events: [],
            talk: [],
            talk_seq: 0,
            chat: [],
            chat_seq: 0,
            speaking: null,
          }),
      );
    app.http.expectOne('/accounts/me/friends').flush(...failure('unauthorized', 401));
    app.http
      .match((r) => r.url === INVITES)
      .forEach((r) => r.flush(...failure('unauthorized', 401)));
    await app.settle();
    button(app, 'Tentar de novo').click();
    await app.settle();
    app.http.expectOne('/accounts/me/friends').flush(NO_FRIENDS);
    app.http.expectOne(INVITES).flush([]);
    await app.settle();
    expect(app.root().textContent).toContain('Você ainda não tem amigos na conta');
  });

  it('com muitos convites pendentes mostra seis e "Ver todos" revela o resto com o foco no sétimo', async () => {
    const people = Array.from({ length: 8 }, (_, n) => ({
      id: `u${n}`,
      handle: `p${n}`,
      display_name: `Pessoa ${n}`,
    }));
    const pending = people.map((p) => ({
      account_id: p.id,
      handle: p.handle,
      display_name: p.display_name,
      created_at: 1,
    }));
    const app = await lobby({
      token: null,
      friends: { friends: people, incoming: [], outgoing: [] },
      pending,
    });
    expect(app.root().querySelectorAll('[aria-label^="Cancelar convite a"]').length).toBe(6);
    button(app, 'Ver todos os 8 convites').click();
    await app.settle();
    expect(app.root().querySelectorAll('[aria-label^="Cancelar convite a"]').length).toBe(8);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Cancelar convite a Pessoa 6');
  });
});
