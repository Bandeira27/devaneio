import type { ArchivedTable, EditorTable } from '@contract/api_responses';
import { TABLE_ID, tableCreated } from '../../testing/fixtures';
import { accessibleName, allByRole, byRole } from '../../testing/query';
import { setup } from '../../testing/setup';
import { semanticProblems } from '../../testing/semantics';

const CAMPAIGNS = [
  { id: 'sombra-do-vale', title: 'A Sombra do Vale', premise: 'Um culto desperta.' },
  { id: 'outra', title: 'Outra Campanha', premise: 'x' },
];
const EDITOR_LIST = [{ id: 'sombra-do-vale', title: 'A Sombra do Vale', writable: true }];

type App = Awaited<ReturnType<typeof setup>>;

/** O servidor responde à lista de mesas da campanha: `null` é o aparelho que não o enxerga (de fora, ou sem editor). */
async function answerTables(
  app: App,
  rows: EditorTable[] | null = null,
  archived: ArchivedTable[] = [],
): Promise<void> {
  await app.settle();
  for (const request of app.http.match((r) => r.url.endsWith('/tables'))) {
    if (rows === null) {
      request.flush(
        { error: { code: 'not_found', message: 'x' } },
        { status: 404, statusText: 'x' },
      );
    } else {
      request.flush(rows);
    }
  }
  for (const request of app.http.match((r) => r.url.endsWith('/archived-tables'))) {
    if (rows === null) {
      request.flush(
        { error: { code: 'not_found', message: 'x' } },
        { status: 404, statusText: 'x' },
      );
    } else {
      request.flush(archived);
    }
  }
  await app.settle();
}

/** Abre uma campanha como o quadro dela faz: pergunta as campanhas e se o editor está ligado. */
async function open(url: string, options: { editor?: boolean } = {}) {
  const app = await setup(url);
  app.http.expectOne('/campaigns').flush(CAMPAIGNS);
  const probe = app.http.expectOne('/editor/campaigns');
  if (options.editor === true) {
    probe.flush(EDITOR_LIST);
  } else {
    probe.flush({ error: { code: 'not_found', message: 'x' } }, { status: 404, statusText: 'x' });
  }
  await answerTables(app);
  return app;
}

/**
 * Os grupos das partes da campanha ativa na barra lateral (Campanha, Roteiro, Mundo...): `role="group"` ligado ao título por
 * `aria-labelledby="side-<campanha>-<n>"`, o que os distingue dos grupos do topo (início, campanhas, configuração).
 */
function partGroups(root: HTMLElement): HTMLElement[] {
  return allByRole(root, 'group').filter((group) =>
    /^side-.+-\d+$/.test(group.getAttribute('aria-labelledby') ?? ''),
  );
}

/** Os links das partes da campanha ativa na barra lateral do app, na ordem em que aparecem. */
const partLinks = (root: HTMLElement): HTMLElement[] =>
  partGroups(root).flatMap((group) => allByRole(group, 'link'));

/** As partes da campanha ativa na barra lateral do app, na ordem em que aparecem. */
const labels = (root: HTMLElement): string[] => partLinks(root).map(accessibleName);

/** A parte marcada como página atual na barra lateral (`aria-current="page"`). */
const currentPart = (root: HTMLElement): HTMLElement | undefined =>
  partLinks(root).find((link) => link.getAttribute('aria-current') === 'page');

describe('Campanha: as partes na barra lateral', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
  });

  it('sem o editor tem só Visão geral e Mesas, e marca a página atual', async () => {
    const { root } = await open('/c/sombra-do-vale');
    expect(labels(root())).toEqual(['Visão geral', 'Mesas']);
    expect(byRole(root(), 'navigation', 'Navegação principal')).not.toBeNull();
    expect(currentPart(root())?.textContent).toContain('Visão geral');
    const entry = byRole(root(), 'link', 'A Sombra do Vale');
    expect(entry?.getAttribute('aria-expanded')).toBe('true');
  });

  it('com o editor ligado ganha o roteiro em grupos: Roteiro, Mundo, História e Mecânica', async () => {
    const { root } = await open('/c/sombra-do-vale', { editor: true });
    expect(labels(root())).toEqual([
      'Visão geral',
      'Mesas',
      'Geral',
      'Prévia',
      'Locais',
      'NPCs',
      'Facções',
      'Marcos',
      'Fatos',
      'Crônica',
      'Recursos',
      'Ficha',
      'Regras',
      'Ações',
    ]);
    const titles = partGroups(root()).map(accessibleName);
    expect(titles).toEqual(['Campanha', 'Roteiro', 'Mundo', 'História', 'Mecânica']);
  });

  it('navegar pela barra troca a página e a marca de atual', async () => {
    const { root, click } = await open('/c/sombra-do-vale');
    await click('.parts a[href="/c/sombra-do-vale/mesas"]');
    expect(root().querySelector('h1')?.textContent).toContain('Mesas');
    expect(currentPart(root())?.textContent).toContain('Mesas');
  });

  it('trocar de parte leva o conteúdo ao começo dele, só se a página tinha passado dali', async () => {
    const { root, click } = await open('/c/sombra-do-vale');
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 900 });
    const main = root().querySelector('.campaign__main') as HTMLElement;
    vi.spyOn(main, 'getBoundingClientRect').mockReturnValue({ top: -700 } as DOMRect);
    await click('a[href="/c/sombra-do-vale/mesas"]');
    await new Promise((resolve) => setTimeout(resolve));
    expect(scrollTo).toHaveBeenCalledWith({ top: 200 }); // o começo do conteúdo, não o topo da página
    scrollTo.mockClear();
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 100 });
    vi.spyOn(main, 'getBoundingClientRect').mockReturnValue({ top: 300 } as DOMRect); // o conteúdo ainda está abaixo
    await click('a[href="/c/sombra-do-vale"]');
    await new Promise((resolve) => setTimeout(resolve));
    expect(scrollTo).not.toHaveBeenCalled(); // já estava acima do começo: nada se mexe
  });

  it('gravar a campanha nova (o id muda no endereço, a parte não) não rola o conteúdo', async () => {
    const app = await setup('/c/nova/roteiro/locais');
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush(EDITOR_LIST);
    await app.settle();
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 900 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: -700,
    } as DOMRect);
    await app.router.navigate(['/c', 'sombra-do-vale', 'roteiro', 'locais'], { replaceUrl: true });
    await app.settle();
    await new Promise((resolve) => setTimeout(resolve));
    expect(scrollTo).not.toHaveBeenCalled();
    for (const request of app.http.match(() => true)) {
      request.flush([]);
    }
  });

  it('mudar só a busca do endereço não rola o conteúdo', async () => {
    const { root, router, settle } = await open('/c/sombra-do-vale/mesas');
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 900 });
    const main = root().querySelector('.campaign__main') as HTMLElement;
    vi.spyOn(main, 'getBoundingClientRect').mockReturnValue({ top: -700 } as DOMRect);
    await router.navigate([], { queryParams: { q: 'x' } });
    await settle();
    await new Promise((resolve) => setTimeout(resolve));
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('a primeira carga não rola nada', async () => {
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 900 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: -700,
    } as DOMRect);
    await open('/c/sombra-do-vale/mesas');
    await new Promise((resolve) => setTimeout(resolve));
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('numa rota com parâmetro a barra marca a parte certa', async () => {
    const { root } = await open('/c/sombra-do-vale/roteiro/locais', { editor: true });
    expect(currentPart(root())?.textContent).toContain('Locais');
  });

  it('uma campanha que o servidor não conhece diz isso e volta às campanhas', async () => {
    const app = await setup('/c/nao-existe');
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush([]);
    await app.settle();
    await answerTables(app);
    app.http.expectOne('/campaigns').flush(CAMPAIGNS); // relê, caso tenha acabado de ser gravada
    app.http.expectOne('/editor/campaigns').flush([]);
    await app.settle();
    await answerTables(app);
    expect(app.root().textContent).toContain('Não encontrei esta campanha');
    expect(app.root().querySelector('a[href="/"]')).not.toBeNull();
  });

  it('a campanha nova só tem o roteiro, sem consultar o catálogo por ela', async () => {
    const app = await setup('/c/nova/roteiro');
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush(EDITOR_LIST);
    await app.settle();
    expect(labels(app.root())).toEqual([
      'Geral',
      'Prévia',
      'Locais',
      'NPCs',
      'Facções',
      'Marcos',
      'Fatos',
      'Crônica',
      'Recursos',
      'Ficha',
      'Regras',
      'Ações',
    ]);
    const entry = byRole(app.root(), 'link', 'Nova campanha');
    expect(entry?.getAttribute('aria-expanded')).toBe('true');
    expect(currentPart(app.root())?.textContent).toContain('Geral');
  });
});

describe('Campanha: visão geral', () => {
  it('a tela tem estrutura semântica: main, um h1, títulos em ordem e nome em tudo que se opera', async () => {
    expect(semanticProblems((await open('/c/sombra-do-vale')).root())).toEqual([]);
  });

  it('a lista de mesas tem estrutura semântica', async () => {
    expect(semanticProblems((await open('/c/sombra-do-vale/mesas')).root())).toEqual([]);
  });

  it('mostra a premissa e oferece criar a primeira mesa', async () => {
    const { root } = await open('/c/sombra-do-vale');
    expect(root().querySelector('h1')?.textContent).toContain('A Sombra do Vale');
    expect(root().textContent).toContain('Um culto desperta.');
    const create = byRole(root(), 'link', /Criar uma mesa/);
    expect(create).not.toBeNull();
    expect(create?.getAttribute('href')).toBe('/c/sombra-do-vale/nova-mesa'); // sem mesa, vai direto à tela do passo
  });

  it('com mesa guardada desta campanha oferece continuar a mais recente', async () => {
    const app = await setup('/c/sombra-do-vale');
    app.session.save(TABLE_ID, {
      token: 'a',
      playerId: 'p1',
      role: 'host',
      title: 'A Sombra do Vale',
      campaignId: 'sombra-do-vale',
      savedAt: Date.now(),
    });
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush([]);
    await app.settle();
    await answerTables(app);
    const link = byRole(app.root(), 'link', /Continuar a mesa/) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(`/mesa/${TABLE_ID}`);
  });
});

describe('Campanha: mesas', () => {
  const saved = {
    token: 'a',
    playerId: 'p1',
    role: 'host' as const,
    title: 'A Sombra do Vale',
    savedAt: Date.now(),
  };

  it('lista só as mesas desta campanha, e as antigas (sem o id) casam pelo título', async () => {
    const app = await setup('/c/sombra-do-vale/mesas');
    app.session.save(TABLE_ID, { ...saved, campaignId: 'sombra-do-vale' });
    app.session.save('1111111111111111', { ...saved, title: 'A Sombra do Vale', savedAt: 5 });
    app.session.save('2222222222222222', {
      ...saved,
      title: 'Outra Campanha',
      campaignId: 'outra',
      savedAt: 6,
    });
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush([]);
    await app.settle();
    await answerTables(app);
    const items = Array.from(app.root().querySelectorAll('[data-table-id]')).map((el) =>
      el.getAttribute('data-table-id'),
    );
    expect(items).toEqual([TABLE_ID, '1111111111111111']);
  });

  it('mesas com o mesmo nome mostram o dia e a hora exatos, e o título da lista leva a contagem', async () => {
    const app = await setup('/c/sombra-do-vale/mesas');
    app.session.save(TABLE_ID, { ...saved, campaignId: 'sombra-do-vale' });
    app.session.save('1111111111111111', { ...saved, campaignId: 'sombra-do-vale', savedAt: 5 });
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush([]);
    await app.settle();
    await answerTables(app);
    const notes = Array.from(app.root().querySelectorAll('[data-table-id]')).map(
      (el) => el.textContent ?? '',
    );
    expect(notes).toHaveLength(2);
    expect(notes.every((text) => /\d{2}:\d{2}/.test(text))).toBe(true);
    expect(app.root().querySelector('#titulo-guardadas')?.textContent).toContain('(2)');
  });

  it('mesa de nome único continua com o "quando" relativo, sem hora', async () => {
    const app = await setup('/c/sombra-do-vale/mesas');
    app.session.save(TABLE_ID, { ...saved, campaignId: 'sombra-do-vale' });
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush([]);
    await app.settle();
    await answerTables(app);
    expect(app.root().querySelector('[data-table-id]')?.textContent).toContain('hoje');
  });

  it('a lista só aponta para a tela de criar: um botão, sem formulário nem passos', async () => {
    const app = await open('/c/sombra-do-vale/mesas');
    const link = app.root().querySelector('a[href="/c/sombra-do-vale/nova-mesa"]');
    expect(link?.textContent).toContain('Criar uma mesa');
    expect(app.root().querySelector('form')).toBeNull();
    expect(app.root().querySelector('dv-steps')).toBeNull();
  });

  it('sem mesa nenhuma, a lista explica o que é uma mesa antes do botão', async () => {
    const app = await open('/c/sombra-do-vale/mesas');
    expect(app.root().querySelector('#sem-mesas')?.textContent).toContain('ainda não tem mesa');
  });

  it('com mesa guardada, a explicação do estado vazio some', async () => {
    const app = await setup('/c/sombra-do-vale/mesas');
    app.session.save(TABLE_ID, { ...saved, campaignId: 'sombra-do-vale' });
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush([]);
    await app.settle();
    await answerTables(app);
    expect(app.root().querySelector('#sem-mesas')).toBeNull();
  });

  it('criar mesa pede o nome, envia a campanha e vai ao passo do personagem', async () => {
    const app = await setup('/c/sombra-do-vale/nova-mesa'); // fora do quadro da campanha: nada a perguntar além de criar
    await app.submit();
    expect(app.root().textContent).toContain('Escreva o seu nome.');
    app.http.expectNone('/tables');
    await app.type('input[type="text"]', 'Ana');
    await app.submit();
    const request = app.http.expectOne('/tables');
    expect(request.request.body).toEqual({ campaign_id: 'sombra-do-vale', host_name: 'Ana' });
    request.flush(tableCreated());
    await app.settle();
    expect(app.router.url).toBe(`/mesa/${TABLE_ID}/personagem`); // o caminho segue: depois da mesa, o personagem
    expect(app.session.get(TABLE_ID)?.campaignId).toBe('sombra-do-vale');
  });

  it('fora da máquina do servidor, criar mesa sem conta explica e leva a entrar', async () => {
    const app = await setup('/c/sombra-do-vale/nova-mesa');
    await app.type('input[type="text"]', 'Ana');
    await app.submit();
    app.http
      .expectOne('/tables')
      .flush(
        { error: { code: 'sign_in_required', message: 'x' } },
        { status: 401, statusText: 'x' },
      );
    await app.settle();
    expect(app.root().textContent).toContain('entre numa conta');
    const enter = byRole(app.root(), 'link', /Entrar numa conta/);
    expect(enter?.getAttribute('href')).toBe('/conta');
    expect(app.router.url).toBe('/c/sombra-do-vale/nova-mesa'); // não segue para o personagem
  });

  it('criar mesa é o passo Mesa no palco, à frente do contexto, com a saída para a lista abaixo do formulário', async () => {
    const app = await setup('/c/sombra-do-vale/nova-mesa'); // fora do quadro da campanha: nada a perguntar além de criar
    const context = app.root().querySelector('.dv-stage__context');
    expect(context?.firstElementChild?.tagName.toLowerCase()).toBe('dv-steps');
    expect(context?.querySelector('[aria-current="step"]')?.textContent).toContain('Mesa');
    // a saída fica junto da ação que ela cancela (abaixo do formulário), não solta na coluna de contexto
    expect(context?.querySelector('a[href="/c/sombra-do-vale/mesas"]')).toBeNull();
    const task = app.root().querySelector('.dv-stage__task');
    expect(task?.lastElementChild?.getAttribute('href')).toBe('/c/sombra-do-vale/mesas');
    expect(task?.lastElementChild?.textContent).toContain('Voltar às mesas');
    expect(app.root().querySelector('dv-campaign-shell')).toBeNull(); // fora do quadro da campanha: o foco é o caminho
    expect(currentPart(app.root())).toBeUndefined(); // e nada de "Mesas" marcado na barra
  });

  it('esquecer uma mesa pode ser desfeito', async () => {
    const app = await setup('/c/sombra-do-vale/mesas');
    app.session.save(TABLE_ID, { ...saved, campaignId: 'sombra-do-vale' });
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush([]);
    await app.settle();
    await answerTables(app);
    await app.click('.saved__forget');
    expect(app.session.get(TABLE_ID)).toBeNull();
    expect(app.root().textContent).toContain('esquecida neste navegador');
    expect(document.activeElement?.classList.contains('toast__action')).toBe(true);
    await app.click('.toast__action');
    expect(app.session.get(TABLE_ID)).not.toBeNull();
    expect(app.root().querySelector('[data-table-id]')).not.toBeNull();
    expect(document.querySelector('[data-toast-id]')).toBeNull();
  });

  it('dispensar o aviso de esquecer encerra o desfazer: a mesa fica esquecida', async () => {
    const app = await setup('/c/sombra-do-vale/mesas');
    app.session.save(TABLE_ID, { ...saved, campaignId: 'sombra-do-vale' });
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush([]);
    await app.settle();
    await answerTables(app);
    await app.click('.saved__forget');
    await app.click('.toast__close');
    expect(document.querySelector('[data-toast-id]')).toBeNull();
    expect(app.session.get(TABLE_ID)).toBeNull();
  });
});

describe('Endereços antigos do editor', () => {
  it('/editor/<id>/<seção> leva à mesma seção do roteiro da campanha', async () => {
    const app = await setup('/editor/sombra-do-vale/locais');
    expect(app.router.url).toBe('/c/sombra-do-vale/roteiro/locais');
  });

  it('/editor leva à lista de campanhas', async () => {
    const app = await setup('/editor');
    expect(app.router.url).toBe('/');
  });
});

const SERVER_TABLE: EditorTable = {
  table_id: TABLE_ID,
  phase: 'running',
  ending: null,
  host_name: 'Ana',
  players: 2,
  updated_at: Date.now() / 1000,
};

/** O botão de uma folha aberta, pelo texto. */
function sheetButton(label: string): HTMLButtonElement | undefined {
  const dialog = allByRole(document.body, 'dialog')[0];
  return dialog
    ? (allByRole(dialog, 'button').find((b) => b.textContent?.includes(label)) as
        HTMLButtonElement | undefined)
    : undefined;
}

async function openWithServer(url: string, rows: EditorTable[]) {
  const app = await setup(url);
  app.http.expectOne('/campaigns').flush(CAMPAIGNS);
  app.http.expectOne('/editor/campaigns').flush(EDITOR_LIST);
  await answerTables(app, rows);
  return app;
}

describe('Campanha: o servidor manda na lista de mesas', () => {
  it('a visão geral conta as mesas do servidor que este navegador não conhece', async () => {
    const app = await openWithServer('/c/sombra-do-vale', [SERVER_TABLE]);
    const text = app.root().textContent ?? '';
    expect(text).toContain('tem 1 mesa, mas este navegador');
    expect(text).not.toContain('Você ainda não tem mesa');
    expect(byRole(app.root(), 'link', 'Ver as mesas')?.getAttribute('href')).toBe(
      '/c/sombra-do-vale/mesas',
    );
  });

  it('sem nenhuma mesa no servidor, a visão geral não fala em "aparelho"', async () => {
    const app = await openWithServer('/c/sombra-do-vale', []);
    expect(app.root().textContent).toContain('Você ainda não tem mesa nesta campanha.');
  });

  it('a lista de mesas mostra a mesa só do servidor, no vocabulário do jogo, com assumir e arquivar', async () => {
    const app = await openWithServer('/c/sombra-do-vale/mesas', [SERVER_TABLE]);
    const text = app.root().textContent ?? '';
    expect(text).toContain('Mesas desta campanha');
    expect(text).toContain('Mesa de Ana');
    expect(text).toContain('em jogo');
    expect(text).toContain('2 jogadores · hoje');
    expect(text).toContain('sem acesso aqui');
    expect(text).toContain('Assumir como anfitrião');
    expect(text).toContain('Arquivar');
    expect(text).not.toContain(TABLE_ID);
  });

  it('uma mesa guardada que o servidor não tem mais some da lista', async () => {
    const app = await setup('/c/sombra-do-vale/mesas');
    app.session.save(TABLE_ID, {
      token: 'a',
      playerId: 'p1',
      role: 'host',
      title: 'A Sombra do Vale',
      campaignId: 'sombra-do-vale',
      savedAt: Date.now(),
    });
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush(EDITOR_LIST);
    await answerTables(app, []);
    expect(app.root().querySelector('[data-table-id]')).toBeNull();
  });

  it('assumir como anfitrião confirma, guarda o token novo e abre a mesa', async () => {
    const app = await openWithServer('/c/sombra-do-vale/mesas', [SERVER_TABLE]);
    await app.click('.saved__assume');
    expect(document.body.textContent).toContain('deixam de valer');
    sheetButton('Assumir')?.click();
    await app.settle();
    const request = app.http.expectOne(`/editor/tables/${TABLE_ID}/host-access`);
    expect(request.request.method).toBe('POST');
    request.flush({
      table_id: TABLE_ID,
      player_id: 'p1',
      token: 'token-novo',
      invite_code: 'convite-novo',
    });
    await app.settle();
    const saved = app.session.get(TABLE_ID);
    expect([saved?.token, saved?.role, saved?.campaignId]).toEqual([
      'token-novo',
      'host',
      'sombra-do-vale',
    ]);
    expect(app.router.url).toBe(`/mesa/${TABLE_ID}`);
  });

  it('arquivar confirma, arquiva no servidor e atualiza a lista; cancelar não manda nada', async () => {
    const app = await openWithServer('/c/sombra-do-vale/mesas', [SERVER_TABLE]);
    await app.click('[data-table-id] .saved__archive');
    sheetButton('Voltar')?.click();
    await app.settle();
    app.http.expectNone(`/editor/tables/${TABLE_ID}`);
    await app.click('[data-table-id] .saved__archive');
    sheetButton('Arquivar a mesa')?.click();
    await app.settle();
    const request = app.http.expectOne(`/editor/tables/${TABLE_ID}`);
    expect(request.request.method).toBe('DELETE');
    request.flush({ table_id: TABLE_ID });
    await answerTables(app, []);
    expect(app.root().querySelector('[data-table-id]')).toBeNull();
  });

  it('se o arquivamento falha, o erro aparece e a mesa continua na lista', async () => {
    const app = await openWithServer('/c/sombra-do-vale/mesas', [SERVER_TABLE]);
    await app.click('[data-table-id] .saved__archive');
    sheetButton('Arquivar a mesa')?.click();
    await app.settle();
    app.http
      .expectOne(`/editor/tables/${TABLE_ID}`)
      .flush(
        { error: { code: 'internal', message: 'erro interno' } },
        { status: 500, statusText: 'x' },
      );
    await app.settle();
    expect(app.root().textContent).toContain('O servidor falhou');
    expect(app.root().querySelector('[data-table-id]')).not.toBeNull();
  });
});

describe('Campanha: mesas arquivadas', () => {
  const ARCHIVED: ArchivedTable = {
    table_id: 'aaaaaaaaaaaaaaaa',
    phase: 'running',
    ending: null,
    host_name: 'Ana',
    players: 2,
    updated_at: 1_700_000_000,
    archived_at: 1_700_000_500,
  };
  const OPEN = { error: { code: 'not_found', message: 'x' } };

  /** Abre as mesas da campanha com o editor ligado e uma mesa arquivada no servidor. */
  async function openArchived() {
    const app = await setup('/c/sombra-do-vale/mesas?aba=arquivadas');
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush(EDITOR_LIST);
    await answerTables(app, [], [ARCHIVED]);
    return app;
  }

  function button(app: App, label: string): HTMLButtonElement | undefined {
    return Array.from(app.root().querySelectorAll('button')).find((b) =>
      b.textContent?.includes(label),
    );
  }

  it('lista as arquivadas à parte, com o vocabulário do jogo e sem ids', async () => {
    const app = await openArchived();
    const text = app.root().textContent ?? '';
    expect(text).toContain('Arquivadas');
    expect(text).toContain('Mesa de Ana');
    expect(text).toContain('em jogo');
    expect(text).toContain('2 jogadores · jogada pela última vez');
    expect(text).not.toContain('aaaaaaaaaaaaaaaa');
    expect(button(app, 'Restaurar')).toBeDefined();
    expect(button(app, 'Ver histórico')).toBeDefined();
    expect(button(app, 'Apagar de vez')).toBeDefined();
  });

  it('sem arquivadas, a seção nem aparece', async () => {
    const app = await setup('/c/sombra-do-vale/mesas');
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush(EDITOR_LIST);
    await answerTables(app, []);
    expect(app.root().textContent).not.toContain('Mesas arquivadas');
  });

  it('restaurar manda ao servidor e atualiza as listas, sem pedir confirmação', async () => {
    const app = await openArchived();
    button(app, 'Restaurar')?.click();
    await app.settle();
    const restore = app.http.expectOne('/editor/archived-tables/aaaaaaaaaaaaaaaa/restore');
    expect(restore.request.method).toBe('POST');
    restore.flush({
      table_id: ARCHIVED.table_id,
      phase: 'running',
      host_name: 'Ana',
      players: 2,
      updated_at: 1_700_000_500,
    });
    await answerTables(app, [], []);
    expect(app.root().textContent).not.toContain('Mesas arquivadas');
  });

  it('restaurar que o servidor recusa mostra o motivo e mantém a mesa arquivada', async () => {
    const app = await openArchived();
    button(app, 'Restaurar')?.click();
    await app.settle();
    app.http.expectOne('/editor/archived-tables/aaaaaaaaaaaaaaaa/restore').flush(
      {
        error: {
          code: 'table_unreadable',
          message: 'a partida não combina mais com a campanha: ela segue arquivada',
        },
      },
      { status: 409, statusText: 'x' },
    );
    await app.settle();
    expect(app.root().textContent).toContain('não combina mais com a campanha');
    expect(app.root().textContent).toContain('Arquivadas');
  });

  it('apagar de vez confirma antes; cancelar não manda nada', async () => {
    const app = await openArchived();
    button(app, 'Apagar de vez')?.click();
    await app.settle();
    expect(document.body.textContent).toContain('Isto não tem volta');
    sheetButton('Voltar')?.click();
    await app.settle();
    app.http.expectNone('/editor/archived-tables/aaaaaaaaaaaaaaaa');
  });

  it('apagar de vez confirmado apaga no servidor e atualiza a lista', async () => {
    const app = await openArchived();
    button(app, 'Apagar de vez')?.click();
    await app.settle();
    sheetButton('Apagar de vez')?.click();
    await app.settle();
    const purge = app.http.expectOne('/editor/archived-tables/aaaaaaaaaaaaaaaa');
    expect(purge.request.method).toBe('DELETE');
    purge.flush({ table_id: ARCHIVED.table_id });
    await answerTables(app, [], []);
    expect(app.root().textContent).not.toContain('Mesas arquivadas');
  });

  it('ver histórico abre o log da mesa, em ordem, e some ao fechar', async () => {
    const app = await openArchived();
    button(app, 'Ver histórico')?.click();
    await app.settle();
    app.http.expectOne('/editor/archived-tables/aaaaaaaaaaaaaaaa/log').flush({
      table_id: ARCHIVED.table_id,
      turn: 2,
      events: [
        { index: 0, turn: 0, kind: 'start', text: 'A partida começou.' },
        { index: 1, turn: 1, kind: 'check', text: 'Ana testa lutar: sucesso.' },
        { index: 2, turn: 1, kind: 'note', text: '' },
      ],
    });
    await app.settle();
    const sheet = document.body.textContent ?? '';
    expect(sheet).toContain('Histórico: mesa de Ana');
    expect(sheet.indexOf('A partida começou.')).toBeLessThan(sheet.indexOf('Ana testa lutar'));
    const history = byRole(document.body, 'list', 'Eventos da mesa, do primeiro ao último');
    expect(allByRole(history as HTMLElement, 'listitem')).toHaveLength(2); // o evento sem texto não aparece
    sheetButton('Fechar')?.click();
    await app.settle();
    expect(byRole(document.body, 'list', 'Eventos da mesa, do primeiro ao último')).toBeNull();
  });

  it('falha ao ler o histórico mostra o erro e oferece tentar de novo', async () => {
    const app = await openArchived();
    button(app, 'Ver histórico')?.click();
    await app.settle();
    app.http
      .expectOne('/editor/archived-tables/aaaaaaaaaaaaaaaa/log')
      .flush(OPEN, { status: 404, statusText: 'x' });
    await app.settle();
    expect(document.body.textContent).toContain('Tentar de novo');
  });

  it('tentar de novo mantém o botão (e o foco) e mostra o log quando a segunda leitura dá certo', async () => {
    const app = await openArchived();
    button(app, 'Ver histórico')?.click();
    await app.settle();
    app.http
      .expectOne('/editor/archived-tables/aaaaaaaaaaaaaaaa/log')
      .flush(OPEN, { status: 404, statusText: 'x' });
    await app.settle();
    const retry = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Tentar de novo'),
    ) as HTMLButtonElement;
    retry.focus();
    retry.click();
    await app.settle();
    expect(document.body.contains(retry)).toBe(true); // o botão não saiu da tela durante a nova tentativa
    expect(retry.getAttribute('aria-busy')).toBe('true');
    app.http.expectOne('/editor/archived-tables/aaaaaaaaaaaaaaaa/log').flush({
      table_id: ARCHIVED.table_id,
      turn: 0,
      events: [{ index: 0, turn: 0, kind: 'start', text: 'A partida começou.' }],
    });
    await app.settle();
    expect(document.body.textContent).toContain('Início');
    expect(document.body.textContent).toContain('A partida começou.');
  });

  it('o histórico vazio usa o estado de vazio da tela', async () => {
    const app = await openArchived();
    button(app, 'Ver histórico')?.click();
    await app.settle();
    app.http
      .expectOne('/editor/archived-tables/aaaaaaaaaaaaaaaa/log')
      .flush({ table_id: ARCHIVED.table_id, turn: 0, events: [] });
    await app.settle();
    expect(document.body.textContent).toContain('Esta mesa não tem nada registrado.');
  });

  it('restaurar avisa o que aconteceu e a mesa volta para a lista de cima, com o foco nela', async () => {
    const app = await openArchived();
    button(app, 'Restaurar')?.click();
    await app.settle();
    app.http.expectOne('/editor/archived-tables/aaaaaaaaaaaaaaaa/restore').flush({
      table_id: ARCHIVED.table_id,
      phase: 'running',
      host_name: 'Ana',
      players: 2,
      updated_at: 1_700_000_500,
    });
    await answerTables(
      app,
      [
        {
          table_id: ARCHIVED.table_id,
          phase: 'running',
          ending: null,
          host_name: 'Ana',
          players: 2,
          updated_at: 1_700_000_500,
        },
      ],
      [],
    );
    const text = app.root().textContent ?? '';
    expect(text).toContain('Mesa restaurada.');
    expect(text).toContain('Assumir como anfitrião'); // reaparece na lista de cima (o navegador não tem o acesso)
    expect(app.router.url).not.toContain('arquivadas');
    expect(app.root().querySelector('[role="status"]')?.textContent).toContain('Mesa restaurada.');
    expect(document.activeElement?.classList.contains('saved__assume')).toBe(true);
  });

  it('um erro do servidor aparece uma só vez, mesmo com mesas ativas e arquivadas na tela', async () => {
    const app = await setup('/c/sombra-do-vale/mesas?aba=arquivadas');
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush(EDITOR_LIST);
    await answerTables(
      app,
      [
        {
          table_id: 'bbbbbbbbbbbbbbbb',
          phase: 'lobby',
          ending: null,
          host_name: 'Bia',
          players: 1,
          updated_at: 1,
        },
      ],
      [ARCHIVED],
    );
    button(app, 'Restaurar')?.click();
    await app.settle();
    app.http
      .expectOne('/editor/archived-tables/aaaaaaaaaaaaaaaa/restore')
      .flush({ error: { code: 'table_limit', message: 'x' } }, { status: 409, statusText: 'x' });
    await app.settle();
    expect(app.root().querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(app.root().textContent).toContain('Arquive ou apague outra mesa');
  });

  it('arquivar e apagar de vez também avisam; as linhas arquivadas dizem quando foram jogadas', async () => {
    const app = await openArchived();
    expect(app.root().textContent).toContain('jogada pela última vez');
    button(app, 'Apagar de vez')?.click();
    await app.settle();
    expect(document.body.textContent).toContain('Mesa de Ana');
    sheetButton('Apagar de vez')?.click();
    await app.settle();
    app.http
      .expectOne('/editor/archived-tables/aaaaaaaaaaaaaaaa')
      .flush({ table_id: ARCHIVED.table_id });
    await answerTables(app, [], []);
    expect(app.root().textContent).toContain('Mesa apagada de vez.');
  });
});

describe('Campanha: as mesas em tabs por status', () => {
  const NOW = Date.now() / 1000;
  const row = (id: string, host: string, over: Partial<EditorTable> = {}): EditorTable => ({
    table_id: id,
    phase: 'running',
    ending: null,
    host_name: host,
    players: 2,
    updated_at: NOW,
    ...over,
  });
  const LIVE = row('1111111111111111', 'Ana');
  const PAUSED = row('2222222222222222', 'Bia', { phase: 'paused' });
  const WON = row('3333333333333333', 'Caio', { phase: 'ended', ending: 'won' });
  const LOST = row('4444444444444444', 'Dora', { phase: 'ended', ending: 'lost' });
  const OLD = row('5555555555555555', 'Eli', { phase: 'ended' });
  const ARCHIVED: ArchivedTable = {
    table_id: 'aaaaaaaaaaaaaaaa',
    phase: 'ended',
    ending: 'won',
    host_name: 'Fê',
    players: 3,
    updated_at: NOW - 86_400 * 30,
    archived_at: NOW - 86_400,
  };

  async function open(url: string, rows: EditorTable[], archived: ArchivedTable[] = []) {
    const app = await setup(url);
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush(EDITOR_LIST);
    await answerTables(app, rows, archived);
    return app;
  }

  const tabs = (app: App) =>
    Array.from(app.root().querySelectorAll('[role=tab]')).map((t) =>
      (t.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );
  const seals = (app: App) =>
    Array.from(app.root().querySelectorAll('dv-record dv-badge:first-of-type')).map((b) =>
      (b.textContent ?? '').trim(),
    );

  it('com o servidor, as mesas se dividem em Em jogo, Encerradas e Arquivadas, com a contagem', async () => {
    const app = await open('/c/sombra-do-vale/mesas', [LIVE, PAUSED, WON, LOST, OLD], [ARCHIVED]);
    expect(tabs(app)).toEqual(['Em jogo 2', 'Encerradas 3', 'Arquivadas 1']);
  });

  it('abre em Em jogo, com o selo da fase de cada mesa', async () => {
    const app = await open('/c/sombra-do-vale/mesas', [LIVE, PAUSED, WON]);
    expect(seals(app)).toEqual(['em jogo', 'pausada']);
    expect(app.root().querySelector('[role=tab][aria-selected=true]')?.textContent).toContain(
      'Em jogo',
    );
  });

  it('abre em Encerradas quando nenhuma mesa está em jogo, e o selo diz vencida, perdida ou só encerrada', async () => {
    const app = await open('/c/sombra-do-vale/mesas', [WON, LOST, OLD]);
    expect(app.root().querySelector('[role=tab][aria-selected=true]')?.textContent).toContain(
      'Encerradas',
    );
    expect(seals(app).sort()).toEqual(['encerrada', 'perdida', 'vencida']);
  });

  it('?aba=arquivadas abre as arquivadas, com histórico, restaurar e apagar de vez', async () => {
    const app = await open('/c/sombra-do-vale/mesas?aba=arquivadas', [LIVE], [ARCHIVED]);
    const text = app.root().textContent ?? '';
    expect(text).toContain('Mesa de Fê');
    expect(text).toContain('vencida');
    expect(text).toContain('arquivada');
    expect(byRole(app.root(), 'button', /^Restaurar:/)).not.toBeNull();
    expect(byRole(app.root(), 'button', /^Ver o histórico:/)).not.toBeNull();
    expect(text).not.toContain('Mesa de Ana');
  });

  it('clicar numa tab troca a lista e põe a tab na URL', async () => {
    const app = await open('/c/sombra-do-vale/mesas', [LIVE, WON]);
    (app.root().querySelectorAll('[role=tab]')[1] as HTMLButtonElement).click();
    await app.settle();
    expect(app.router.url).toContain('aba=encerradas');
    expect(app.root().textContent).toContain('Mesa de Caio');
    expect(app.root().textContent).not.toContain('Mesa de Ana');
  });

  it('uma tab vazia explica, em vez de ficar em branco', async () => {
    const app = await open('/c/sombra-do-vale/mesas?aba=encerradas', [LIVE]);
    expect(app.root().textContent).toContain('Nenhuma mesa encerrada ainda');
  });

  it('a mesa guardada neste navegador ganha o selo da fase que o servidor diz', async () => {
    const app = await setup('/c/sombra-do-vale/mesas?aba=encerradas');
    app.session.save(WON.table_id, {
      token: 'a',
      playerId: 'p1',
      role: 'host',
      title: 'A Sombra do Vale',
      campaignId: 'sombra-do-vale',
      savedAt: Date.now(),
    });
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush(EDITOR_LIST);
    await answerTables(app, [WON, LIVE]);
    expect(seals(app)).toEqual(['vencida']); // a guardada, que é da tab Encerradas; a do Ana é só do servidor
    expect(allByRole(app.root(), 'link', /^(Continuar|Abrir) a mesa /).length).toBeGreaterThan(0);
  });

  it('sem o servidor, a lista segue sem tabs (não há fase para dividir)', async () => {
    const app = await setup('/c/sombra-do-vale/mesas');
    app.session.save(TABLE_ID, {
      token: 'a',
      playerId: 'p1',
      role: 'host',
      title: 'A Sombra do Vale',
      campaignId: 'sombra-do-vale',
      savedAt: Date.now(),
    });
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush(EDITOR_LIST);
    await answerTables(app, null);
    expect(app.root().querySelector('[role=tablist]')).toBeNull();
    expect(allByRole(app.root(), 'link', /^(Continuar|Abrir) a mesa /).length).toBeGreaterThan(0);
  });
});
