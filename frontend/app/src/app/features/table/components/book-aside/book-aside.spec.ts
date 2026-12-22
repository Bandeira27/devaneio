import type { BookView, EventsView, TableView } from '@contract/api_responses';
import { TABLE_ID, campaignView, rulesView, tableView } from '../../../../testing/fixtures';
import { allByRole, byRole } from '../../../../testing/query';
import { setup } from '../../../../testing/setup';

/** Os botões das partes do Livro (NPCs, Locais...): o grupo `Partes do Livro` da barra. */
const bookTabs = (aside: HTMLElement | null | undefined): HTMLButtonElement[] =>
  aside
    ? (allByRole(
        byRole(aside, 'group', 'Partes do Livro') as HTMLElement,
        'button',
      ) as HTMLButtonElement[])
    : [];

const url = `/mesa/${TABLE_ID}`;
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
  locations: [
    { id: 'vila', name: 'Vila', description: 'Casas de pedra.', current: false },
    { id: 'floresta', name: 'Floresta', description: 'Pinheiros altos.', current: true },
  ],
  npcs: [
    {
      id: 'ferreiro',
      name: 'Bram',
      description: 'Braços grossos.',
      here: false,
      hostile: false,
      fallen: false,
    },
    { id: 'lobo', name: 'Lobo', description: 'Magro.', here: true, hostile: true, fallen: false },
  ],
  beats: [{ id: 'chegada', title: 'Chegada' }],
  facts: [{ id: 'culto', text: 'Bram é do culto.', about: null }],
  lore: [{ id: 'queda', title: 'A queda', text: 'O reino caiu <b>em silêncio</b>.' }],
  ...over,
});

async function open(table: TableView = tableView({ you: 'p2' })) {
  const app = await setup(url);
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
  const events = (wait: string) =>
    app.http.expectOne(
      (r) => r.url === `/tables/${TABLE_ID}/events` && r.params.get('wait') === wait,
    );
  events('0').flush(eventsView(table.revision));
  await app.settle();
  const aside = (): HTMLElement | null => app.root().querySelector('dv-book-aside');
  const toggle = (): HTMLButtonElement =>
    byRole(app.root(), 'button', /^Livro/) as HTMLButtonElement;
  const openBook = async (view: BookView = bookView()): Promise<void> => {
    toggle().click();
    await app.settle();
    app.http.expectOne(`/tables/${TABLE_ID}/book`).flush(view);
    await app.settle();
  };
  return { ...app, events, aside, toggle, openBook };
}

describe('Livro do jogador (flutua sobre a mesa)', () => {
  it('o botão fica no cabeçalho, fechado, e o Livro só é lido quando se abre', async () => {
    const app = await open();
    expect(app.toggle().textContent).toContain('Livro');
    expect(app.toggle().getAttribute('aria-expanded')).toBe('false');
    expect(app.aside()).toBeNull();
    app.http.expectNone(`/tables/${TABLE_ID}/book`);
  });

  it('o anfitrião não tem o botão do Livro: o dele é a seção do painel', async () => {
    const app = await open(tableView({ role: 'host', you: 'p1' }));
    expect(byRole(app.root(), 'button', /^Livro/)).toBeNull();
    expect(byRole(app.root(), 'button', /Anfitrião/)).not.toBeNull();
  });

  it('abre mostrando a leitura e depois o que o grupo conheceu', async () => {
    const app = await open();
    app.toggle().click();
    await app.settle();
    expect(app.toggle().getAttribute('aria-expanded')).toBe('true');
    expect(app.aside()?.textContent).toContain('Abrindo o Livro');
    app.http.expectOne(`/tables/${TABLE_ID}/book`).flush(bookView());
    await app.settle();
    const text = app.aside()?.textContent ?? '';
    expect(text).toContain('O que o grupo já conheceu.');
    expect(text).toContain('Bram');
    expect(text).toContain('Braços grossos.');
    expect(text).toContain('Hostil');
    expect(text).toContain('Aqui');
  });

  it('as partes são NPCs, Locais, Fatos, Marcos e Crônica, nunca Facções', async () => {
    const app = await open();
    await app.openBook();
    const tabs = bookTabs(app.aside()).map((t) => t.textContent?.replace(/\s+/g, ' ').trim());
    expect(tabs).toEqual(['NPCs (2)', 'Locais (2)', 'Fatos (1)', 'Marcos (1)', 'Crônica (1)']);
  });

  it('fatos e marcos têm a sua parte, com texto', async () => {
    const app = await open();
    await app.openBook();
    const tab = (label: string) =>
      bookTabs(app.aside()).find((b) => b.textContent?.includes(label));
    tab('Fatos')?.click();
    await app.settle();
    expect(app.aside()?.textContent).toContain('Bram é do culto.');
    tab('Marcos')?.click();
    await app.settle();
    expect(app.aside()?.textContent).toContain('Chegada');
  });

  it('um Livro vazio diz isso em palavras', async () => {
    const app = await open();
    await app.openBook(bookView({ npcs: [], facts: [], beats: [] }));
    expect(app.aside()?.textContent).toContain('Vocês ainda não conheceram ninguém.');
  });

  it('descrição com HTML aparece como texto, nunca como marcação', async () => {
    const app = await open();
    await app.openBook(
      bookView({
        npcs: [
          {
            id: 'x',
            name: '<img src=x onerror=alert(1)>',
            description: '<b>negrito</b>',
            here: false,
            hostile: false,
            fallen: false,
          },
        ],
      }),
    );
    expect(app.aside()?.querySelector('img')).toBeNull();
    expect(app.aside()?.querySelector('b')).toBeNull();
    expect(app.aside()?.textContent).toContain('<b>negrito</b>');
  });

  it('Esc fecha o Livro', async () => {
    const app = await open();
    await app.openBook();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await app.settle();
    expect(app.aside()).toBeNull();
    expect(app.toggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('com falha mostra o motivo e "Tentar de novo" lê outra vez', async () => {
    const app = await open();
    app.toggle().click();
    await app.settle();
    app.http
      .expectOne(`/tables/${TABLE_ID}/book`)
      .flush(
        { error: { code: 'x', message: 'O servidor falhou.' } },
        { status: 500, statusText: 'x' },
      );
    await app.settle();
    expect(app.aside()?.textContent).toContain('O servidor falhou.');
    (app.aside()?.querySelector('[dvStateAction]') as HTMLButtonElement).click();
    await app.settle();
    app.http.expectOne(`/tables/${TABLE_ID}/book`).flush(bookView());
    await app.settle();
    expect(app.aside()?.textContent).toContain('Bram');
  });

  it('com o Livro aberto, a mesa andar relê o Livro', async () => {
    const app = await open();
    await app.openBook();
    app.events('20').flush(eventsView(4));
    await app.settle();
    app.http.expectOne(`/tables/${TABLE_ID}`).flush(tableView({ you: 'p2', revision: 4 }));
    app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView());
    await app.settle();
    app.http.expectOne(`/tables/${TABLE_ID}/book`).flush(bookView({ facts: [] }));
    await app.settle();
    const tab = bookTabs(app.aside()).map((t) => t.textContent?.replace(/\s+/g, ' ').trim());
    expect(tab).toContain('Fatos (0)');
  });
  it('tem um título só ("Livro") e a busca tem rótulo', async () => {
    const app = await open();
    await app.openBook();
    const titles = Array.from(app.aside()?.querySelectorAll('h2') ?? []).map((h) =>
      h.textContent?.trim(),
    );
    expect(titles).toEqual(['Livro']);
  });

  it('relida com falha, o Livro velho continua e avisa que pode estar velho', async () => {
    const app = await open();
    await app.openBook();
    app.events('20').flush(eventsView(4));
    await app.settle();
    app.http.expectOne(`/tables/${TABLE_ID}`).flush(tableView({ you: 'p2', revision: 4 }));
    app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView());
    await app.settle();
    app.http
      .expectOne(`/tables/${TABLE_ID}/book`)
      .flush({ error: { code: 'x', message: 'Falhou.' } }, { status: 500, statusText: 'x' });
    await app.settle();
    expect(app.aside()?.textContent).toContain('pode estar velho');
    expect(app.aside()?.textContent).toContain('Bram');
  });

  it('Esc na busca com texto só apaga o texto; sem texto, fecha o Livro', async () => {
    const app = await open();
    await app.openBook();
    const input = app.aside()?.querySelector('input[type=search]') as HTMLInputElement;
    input.value = 'bram';
    input.dispatchEvent(new Event('input'));
    await app.settle();
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await app.settle();
    expect(app.aside()).not.toBeNull();
    expect(input.value).toBe('');
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await app.settle();
    expect(app.aside()).toBeNull();
  });

  it('a Crônica é uma parte do Livro e mostra o texto da página como texto', async () => {
    const app = await open();
    await app.openBook();
    const tab = bookTabs(app.aside()).find((t) => t.textContent?.includes('Crônica'));
    expect(tab?.textContent).toContain('Crônica (1)');
    tab?.click();
    await app.settle();
    expect(app.aside()?.querySelector('h3')?.textContent).toContain('A queda');
    expect(app.aside()?.textContent).toContain('O reino caiu <b>em silêncio</b>.');
    expect(app.aside()?.querySelector('b')).toBeNull();
  });

  it('sem páginas, a Crônica diz que está vazia', async () => {
    const app = await open();
    await app.openBook(bookView({ lore: [] }));
    const tab = bookTabs(app.aside()).find((t) => t.textContent?.includes('Crônica'));
    tab?.click();
    await app.settle();
    expect(app.aside()?.textContent).toContain('A crônica ainda não tem páginas.');
  });

  it('busca sem resultado na Crônica diz que nenhuma página corresponde e conta zero', async () => {
    const app = await open();
    await app.openBook();
    const tab = bookTabs(app.aside()).find((t) => t.textContent?.includes('Crônica'));
    tab?.click();
    await app.settle();
    const input = app.aside()?.querySelector('input[type=search]') as HTMLInputElement;
    input.value = 'dragão';
    input.dispatchEvent(new Event('input'));
    await app.settle();
    expect(app.aside()?.textContent).toContain('Nenhuma página corresponde à busca');
    expect(app.aside()?.querySelector('[role=status]')?.textContent).toContain('0 páginas');
  });

  it('"Tela cheia" leva à página do Livro e fecha a barra', async () => {
    const app = await open();
    await app.openBook();
    const link = byRole(
      app.aside() as HTMLElement,
      'link',
      'Abrir o Livro em tela cheia',
    ) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(`/mesa/${TABLE_ID}/livro`);
    link.click();
    await app.settle();
    expect(app.aside()).toBeNull();
  });
});
