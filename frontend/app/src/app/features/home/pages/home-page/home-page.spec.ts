import type { DraftSummary } from '@contract/api_responses';
import { INVITE, TABLE_ID } from '../../../../testing/fixtures';
import { setup } from '../../../../testing/setup';
import { allByRole, byRole, openSheet, sheetButton } from '../../../../testing/query';
import { semanticProblems } from '../../../../testing/semantics';

const main = (root: HTMLElement): HTMLElement => byRole(root, 'main') as HTMLElement;
/** Os cards de campanha da lista (os links que abrem uma campanha; "Nova campanha" é à parte). */
const cardsOf = (root: HTMLElement): HTMLElement[] =>
  allByRole(main(root), 'link').filter((a) =>
    /^\/c\/(?!nova\/)/.test(a.getAttribute('href') ?? ''),
  );

const CAMPAIGNS = [
  { id: 'sombra-do-vale', title: 'A Sombra do Vale', premise: 'Um culto desperta.' },
  { id: 'outra', title: 'Outra Campanha', premise: 'x' },
];

const NOT_FOUND = { error: { code: 'not_found', message: 'x' } };

describe('Home', () => {
  /** Abre a tela inicial e responde ao que ela pergunta: as campanhas e se o editor está ligado. */
  async function open(
    options: {
      url?: string;
      editor?: boolean;
      drafts?: DraftSummary[];
      seed?: (app: Awaited<ReturnType<typeof setup>>) => void;
    } = {},
  ) {
    const app = await setup(options.url ?? '/', options.drafts);
    options.seed?.(app);
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    const probe = app.http.expectOne('/editor/campaigns');
    if (options.editor === true) {
      probe.flush([]);
    } else {
      probe.flush(NOT_FOUND, { status: 404, statusText: 'x' });
    }
    await app.settle();
    await app.settle(); // os rascunhos só se leem depois de saber que o editor atende
    return app;
  }

  const saved = (over: object = {}) => ({
    token: 'a',
    playerId: 'p1',
    role: 'host' as const,
    title: 'A Sombra do Vale',
    savedAt: Date.now(),
    ...over,
  });

  it('a tela tem estrutura semântica: main, um h1, títulos em ordem e nome em tudo que se opera', async () => {
    const { root } = await open({ editor: true });
    expect(semanticProblems(root())).toEqual([]);
  });

  it('lista as campanhas do servidor em cards que abrem a campanha', async () => {
    const { root } = await open();
    expect(root().querySelector('h1')?.textContent).toContain('Suas campanhas');
    const cards = cardsOf(root());
    expect(cards.map((c) => c.getAttribute('href'))).toEqual(['/c/sombra-do-vale', '/c/outra']);
    expect(cards[0]?.textContent).toContain('A Sombra do Vale');
    expect(cards[0]?.textContent).toContain('Um culto desperta.');
    expect(cards[0]?.querySelector('dv-emblem')).not.toBeNull();
  });

  it('os cards entram em sequência, no máximo três passos', async () => {
    const { root } = await open();
    const steps = Array.from(root().querySelectorAll<HTMLElement>('.cards__item')).map((el) =>
      el.style.getPropertyValue('--i'),
    );
    expect(steps).toEqual(['0', '1']);
  });

  it('o card marca quantas mesas a campanha tem neste aparelho; as antigas casam pelo título', async () => {
    const { root } = await open({
      seed: (app) => {
        app.session.save(TABLE_ID, saved({ campaignId: 'sombra-do-vale' }));
        app.session.save('1111111111111111', saved({ savedAt: 5 })); // sem o id: casa pelo título
      },
    });
    const [first, second] = cardsOf(root());
    expect(first?.textContent).toContain('2 mesas');
    expect(second?.textContent).not.toContain('mesa');
  });

  it('com mesa guardada oferece continuar a mais recente; sem mesa, a seção nem aparece', async () => {
    const none = await open();
    expect(byRole(none.root(), 'region', 'Continuar de onde parou')).toBeNull();
  });

  it('"Continuar de onde parou" leva à mesa guardada mais recente', async () => {
    const { root } = await open({
      seed: (app) => {
        app.session.save(TABLE_ID, saved({ title: 'Nova', savedAt: 20 }));
        app.session.save(
          '1111111111111111',
          saved({ role: 'player', title: 'Velha', savedAt: 10 }),
        );
      },
    });
    const resume = byRole(root(), 'region', 'Continuar de onde parou') as HTMLElement;
    const link = byRole(resume, 'link', /^Continuar a mesa/) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(`/mesa/${TABLE_ID}`);
    expect(resume.textContent).toContain('Nova');
    expect(resume.textContent).toContain('anfitrião');
  });

  describe('rascunhos', () => {
    const NOW = Date.now() / 1000;
    const draft = (id: string, over: Partial<DraftSummary> = {}): DraftSummary => ({
      id,
      campaign_id: null,
      base_version: null,
      title: `Rascunho ${id}`,
      errors: 0,
      state: 'ready',
      revision: 1,
      updated_at: NOW,
      ...over,
    });
    const region = (root: HTMLElement) => byRole(root, 'region', 'Rascunhos') as HTMLElement;
    const links = (root: HTMLElement) =>
      allByRole(region(root), 'link').map((a) => a.getAttribute('href'));

    it('sem rascunhos não há seção nem título a mais', async () => {
      const { root } = await open({ editor: true });
      expect(region(root())).toBeNull();
      expect(byRole(root(), 'heading', 'Campanhas')).toBeNull();
    });

    it('sem o editor não há rascunhos a mostrar', async () => {
      const { root } = await open({ drafts: [draft('a')] });
      expect(region(root())).toBeNull();
    });

    it('cada rascunho abre no lugar certo: na campanha dele, ou como nova pelo id', async () => {
      const { root } = await open({
        editor: true,
        drafts: [
          draft('a', { campaign_id: 'outra', errors: 2 }),
          draft('b', { campaign_id: 'outra', state: 'locked' }),
          draft('c', { title: '' }),
        ],
      });
      expect(links(root())).toEqual([
        '/c/outra/roteiro',
        '/c/nova/roteiro?rascunho=b',
        '/c/nova/roteiro?rascunho=c',
      ]);
      expect(region(root()).textContent).toContain('2 erros');
      expect(region(root()).textContent).toContain('o rascunho continua numa cópia');
      expect(byRole(root(), 'link', 'Continuar o rascunho de Campanha sem título')).not.toBeNull();
      expect(byRole(root(), 'heading', 'Campanhas')).not.toBeNull();
      expect(semanticProblems(root())).toEqual([]);
    });

    it('mostra os três mais recentes, e os outros sob demanda, com o foco no título', async () => {
      const { root, settle } = await open({
        editor: true,
        drafts: ['a', 'b', 'c', 'd', 'e'].map((id) => draft(id)),
      });
      expect(links(root())).toHaveLength(3);
      byRole(root(), 'button', 'Mostrar os outros 2')?.click();
      await settle();
      expect(links(root())).toHaveLength(5);
      expect(document.activeElement?.textContent).toBe('Rascunhos');
    });

    it('a barra lateral os conta e leva ao título da lista', async () => {
      const { root } = await open({
        url: '/#rascunhos',
        editor: true,
        drafts: [draft('a'), draft('b')],
      });
      const item = byRole(root(), 'link', 'Rascunhos (2)');
      expect(item?.getAttribute('href')).toBe('/#rascunhos');
      expect(item?.getAttribute('aria-current')).toBe('page');
      expect(byRole(root(), 'link', 'Campanhas')?.getAttribute('aria-current')).toBeNull();
      expect(document.activeElement?.textContent).toBe('Rascunhos');
    });

    it('apagar pede confirmação; voltar não apaga nada', async () => {
      const { root, http, settle } = await open({ editor: true, drafts: [draft('a'), draft('b')] });
      byRole(root(), 'button', 'Apagar o rascunho de Rascunho a')?.click();
      await settle();
      expect(openSheet()?.textContent).toContain('apaga a campanha inteira');
      sheetButton('Voltar')?.click();
      await settle();
      http.expectNone('/editor/drafts/a');
      byRole(root(), 'button', 'Apagar o rascunho de Rascunho a')?.click();
      await settle();
      sheetButton('Apagar')?.click();
      await settle();
      const request = http.expectOne('/editor/drafts/a');
      expect(request.request.method).toBe('DELETE');
      request.flush({ id: 'a' });
      await settle();
      expect(links(root())).toEqual(['/c/nova/roteiro?rascunho=b']);
      expect(byRole(root(), 'link', 'Rascunhos (1)')).not.toBeNull();
      expect(document.activeElement?.textContent).toBe('Rascunhos');
    });

    it('se apagar falha, o rascunho continua na lista e a tela diz por quê', async () => {
      const { root, http, settle } = await open({ editor: true, drafts: [draft('a')] });
      byRole(root(), 'button', 'Apagar o rascunho de Rascunho a')?.click();
      await settle();
      sheetButton('Apagar')?.click();
      await settle();
      http
        .expectOne('/editor/drafts/a')
        .flush({ error: { code: 'internal', message: 'x' } }, { status: 500, statusText: 'x' });
      await settle();
      expect(links(root())).toHaveLength(1);
      expect(region(root()).textContent).toContain('Não consegui apagar o rascunho');
    });
  });

  describe('editor de campanhas', () => {
    it('com o editor ligado o último card é "Nova campanha"', async () => {
      const { root } = await open({ editor: true });
      const card = byRole(main(root()), 'link', /Nova campanha/) as HTMLAnchorElement;
      expect(card.getAttribute('href')).toBe('/c/nova/roteiro');
      expect(card.textContent).toContain('Nova campanha');
    });

    it('sem o editor (404) a lista não oferece a campanha nova', async () => {
      const { root } = await open();
      expect(byRole(main(root()), 'link', /Nova campanha/)).toBeNull();
    });

    it('sem o editor, a tela diz que só quem hospeda o servidor cria campanhas', async () => {
      const { root } = await open();
      expect(main(root()).textContent).toContain('Só quem hospeda o servidor cria campanhas');
    });

    it('com o editor ligado o aviso não aparece', async () => {
      const { root } = await open({ editor: true });
      expect(main(root()).textContent).not.toContain('Só quem hospeda o servidor cria campanhas');
    });
  });

  it('se as campanhas não carregam, mostra o erro e deixa tentar de novo', async () => {
    const app = await setup('/');
    app.http.expectOne('/campaigns').error(new ProgressEvent('error'));
    app.http.expectOne('/editor/campaigns').flush(NOT_FOUND, { status: 404, statusText: 'x' });
    await app.settle();
    expect(app.root().querySelector('[role="alert"]')?.textContent).toContain(
      'Sem conexão com o servidor',
    );
    await app.click('dv-state button');
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush(NOT_FOUND, { status: 404, statusText: 'x' });
    await app.settle();
    expect(cardsOf(app.root()).length).toBeGreaterThan(0);
  });

  it('um servidor sem campanhas avisa em vez de mostrar uma grade vazia', async () => {
    const app = await setup('/');
    app.http.expectOne('/campaigns').flush([]);
    app.http.expectOne('/editor/campaigns').flush(NOT_FOUND, { status: 404, statusText: 'x' });
    await app.settle();
    expect(app.root().textContent).toContain('Ainda não há campanhas');
    expect(cardsOf(app.root())).toHaveLength(0);
  });

  describe('convite', () => {
    async function paste(text: string) {
      const app = await open();
      const input = Array.from(app.root().querySelectorAll('input')).find(
        (i) => i.autocomplete === 'off',
      ) as HTMLInputElement;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      await app.settle();
      (app.root().querySelector('form') as HTMLFormElement).dispatchEvent(
        new Event('submit', { cancelable: true }),
      );
      await app.settle();
      return app;
    }

    it('abre um link de convite colado', async () => {
      const { router } = await paste(`http://192.168.0.5:8765/#/entrar/${TABLE_ID}/${INVITE}`);
      await vi.waitFor(() => expect(router.url).toBe(`/entrar/${TABLE_ID}/${INVITE}`));
    });

    it('recusa texto que não é um convite', async () => {
      const { root, router } = await paste('oi, tudo bem?');
      expect(root().textContent).toContain('não parece um link de convite');
      expect(router.url).toBe('/');
    });
  });
});
