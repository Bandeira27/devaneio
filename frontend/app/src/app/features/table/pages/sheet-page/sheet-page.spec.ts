import type { EventsView, TableView } from '@contract/api_responses';
import type { Character, RulesView } from '@contract/api_responses';
import { TABLE_ID, campaignView, rulesView, tableView } from '../../../../testing/fixtures';
import { found } from '../../../../testing/found';
import { setup } from '../../../../testing/setup';
import { byRole } from '../../../../testing/query';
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

async function open(table: TableView, rules: RulesView = rulesView(), token: string | null = 'tk') {
  const app = await setup(`/mesa/${TABLE_ID}/ficha`);
  app.session.save(TABLE_ID, {
    token,
    playerId: 'p2',
    role: 'player',
    title: 'x',
    savedAt: 1,
  });
  app.http.expectOne(`/tables/${TABLE_ID}`).flush(table);
  app.http.expectOne(`/tables/${TABLE_ID}/rules`).flush(rules);
  app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView());
  await app.settle();
  if (table.players.some((p) => p.id === 'p2' && p.character_ids.length > 0)) {
    app.http.match((r) => r.url.endsWith('/events')).forEach((r) => r.flush(eventsView(3)));
    await app.settle();
  }
  return app;
}

describe('Ficha do personagem', () => {
  it('a tela tem estrutura semântica: main, um h1, títulos em ordem e nome em tudo que se opera', async () => {
    const { root } = await open(withCharacter());
    expect(semanticProblems(root())).toEqual([]);
  });

  it('mostra o nome, a vida e os atributos de quem já tem personagem, com volta à mesa', async () => {
    const { root } = await open(withCharacter());
    expect(root().querySelector('h1')?.textContent).toContain('Dara');
    expect(byRole(root(), 'link', /Voltar à mesa/)?.getAttribute('href')).toBe(`/mesa/${TABLE_ID}`);
    const text = root().textContent ?? '';
    expect(text).toContain('Força');
    expect(text).toContain('3');
  });

  it('sem personagem leva à criação, que é onde ele nasce', async () => {
    const { router } = await open(tableView());
    await vi.waitFor(() => expect(router.url).toBe(`/mesa/${TABLE_ID}/personagem`));
  });

  describe('edição', () => {
    const withSheet = (): RulesView => ({
      ...rulesView(),
      sheet: [
        {
          id: 'classe',
          name: 'Classe',
          description: '',
          kind: 'choice',
          options: ['Guerreiro', 'Ladino'],
          max_length: null,
          visible_to: 'all',
        },
        {
          id: 'alcunha',
          name: 'Alcunha',
          description: '',
          kind: 'text',
          options: [],
          max_length: 30,
          visible_to: 'all',
        },
      ],
    });
    const result = { revision: 4, events: [], text: '', status: 'active', turn_ended: false };
    const armed = (): TableView => {
      const table = withCharacter();
      table.state.characters = {
        dara: { ...(table.state.characters['dara'] as Character), inventory: ['espada', 'punhos'] },
      };
      return table;
    };

    it('largar uma arma do sistema pede confirmação antes de ir ao servidor', async () => {
      const { root, http, settle } = await open(armed(), withSheet());
      const drop = [...root().querySelectorAll('button')].find((b) =>
        b.textContent?.includes('Largar Punhos'),
      );
      drop?.click();
      await settle();
      http.expectNone(`/tables/${TABLE_ID}/characters/dara/inventory`);
      expect(document.body.textContent).toContain('Largar Punhos?');
    });

    it('largar um item manda o inventário sem ele, e a arma aparece pelo nome', async () => {
      const { root, http, settle } = await open(armed(), withSheet());
      expect(root().textContent).toContain('Punhos');
      const drop = [...root().querySelectorAll('button')].find((b) =>
        b.textContent?.includes('Largar espada'),
      );
      drop?.click();
      const request = http.expectOne(`/tables/${TABLE_ID}/characters/dara/inventory`);
      expect(request.request.method).toBe('PUT');
      expect(request.request.body).toEqual({ items: ['punhos'] });
      request.flush(result);
      await settle();
    });

    it('guarda um item novo ao fim da lista e limpa o campo', async () => {
      const { root, http, settle } = await open(armed(), withSheet());
      const input = root().querySelector('input[name="novo-item"]') as HTMLInputElement;
      input.value = 'tocha';
      input.dispatchEvent(new Event('input'));
      await settle();
      (root().querySelector('form.sheet__add') as HTMLFormElement).dispatchEvent(
        new Event('submit'),
      );
      const request = http.expectOne(`/tables/${TABLE_ID}/characters/dara/inventory`);
      expect(request.request.body).toEqual({ items: ['espada', 'punhos', 'tocha'] });
      request.flush(result);
      await settle();
      http.match(`/tables/${TABLE_ID}`).forEach((r) => r.flush(armed())); // a foto nova da mesa
      http.match(`/tables/${TABLE_ID}/campaign`).forEach((r) => r.flush(campaignView()));
      await vi.waitFor(async () => {
        await settle();
        expect(input.value).toBe('');
      });
    });

    it('salva só os campos que mudaram', async () => {
      const { root, http, settle } = await open(withCharacter(), withSheet());
      const save = () =>
        [...root().querySelectorAll('button')].find((b) => b.textContent?.includes('Salvar ficha'));
      expect(save()?.getAttribute('aria-disabled')).toBe('true');
      const nick = root().querySelector('input[type="text"]:not([name])') as HTMLInputElement;
      nick.value = 'Gato';
      nick.dispatchEvent(new Event('input'));
      await settle();
      expect(save()?.getAttribute('aria-disabled')).toBeNull();
      save()?.click();
      const request = http.expectOne(`/tables/${TABLE_ID}/characters/dara/sheet`);
      expect(request.request.body).toEqual({ values: { alcunha: 'Gato' } });
      request.flush(result);
      await settle();
    });

    it('com a mesa pausada ou encerrada só lê, e diz por quê', async () => {
      const table = withCharacter();
      table.phase = 'ended';
      const { root } = await open(table, withSheet());
      expect(root().textContent).toContain('encerrada');
      expect(root().querySelector('input[name="novo-item"]')?.hasAttribute('disabled')).toBe(true);
      expect(
        [...root().querySelectorAll('button')].some((b) => b.textContent?.includes('Largar')),
      ).toBe(false);
    });
  });

  it('com a conta, guarda uma cópia do personagem na biblioteca', async () => {
    const app = await open(withCharacter(), rulesView(), null);
    const save = Array.from(app.root().querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Guardar na biblioteca'),
    );
    found(save).click();
    await app.settle();
    const post = app.http.expectOne('/accounts/me/characters');
    expect(post.request.body).toEqual({ table_id: TABLE_ID, character_id: 'dara' });
    post.flush({
      id: 'lib1',
      name: 'Dara',
      system_id: 'default',
      attributes: {},
      sheet: {},
      inventory: [],
      origin_title: 'x',
      updated_at: 1,
    });
    await app.settle();
    expect(document.body.textContent).toContain('Guardado na sua biblioteca: Dara');
  });

  it('a biblioteca cheia mostra o motivo', async () => {
    const app = await open(withCharacter(), rulesView(), null);
    found(
      Array.from(app.root().querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Guardar na biblioteca'),
      ),
    ).click();
    await app.settle();
    app.http
      .expectOne('/accounts/me/characters')
      .flush({ error: { code: 'library_full', message: 'm' } }, { status: 409, statusText: 'x' });
    await app.settle();
    expect(app.root().textContent).toContain('A biblioteca está cheia');
  });

  it('como convidado, só aponta o caminho para a conta', async () => {
    const app = await open(withCharacter());
    expect(app.root().textContent).toContain('Para guardar este personagem na biblioteca');
    expect(app.root().textContent).not.toContain('Guardar na biblioteca');
    expect(app.root().querySelector('#biblioteca-titulo ~ p a')?.getAttribute('href')).toBe(
      '/conta',
    );
  });
});
