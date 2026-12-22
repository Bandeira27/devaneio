import type { RulesView, TableView } from '@contract/api_responses';
import { campaignView, rulesView, tableView, TABLE_ID } from '../../../../testing/fixtures';
import { setup } from '../../../../testing/setup';
import { semanticProblems } from '../../../../testing/semantics';

describe('Personagem', () => {
  const url = `/mesa/${TABLE_ID}/personagem`;

  async function open(
    table: TableView = tableView(),
    npcs = ['ferreiro'],
    rules: RulesView = rulesView(),
  ) {
    const app = await setup(url);
    app.session.save(TABLE_ID, {
      token: 'tk',
      playerId: 'p2',
      role: 'player',
      title: 'x',
      savedAt: 1,
    });
    app.http.expectOne(`/tables/${TABLE_ID}`).flush(table);
    app.http.expectOne(`/tables/${TABLE_ID}/rules`).flush(rules);
    app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView(npcs));
    await app.settle();
    return app;
  }

  const line = (http: Awaited<ReturnType<typeof open>>['http']) =>
    http.expectOne(`/tables/${TABLE_ID}/commands`);

  it('a tela tem estrutura semântica: main, um h1, títulos em ordem e nome em tudo que se opera', async () => {
    const { root } = await open();
    expect(semanticProblems(root())).toEqual([]);
  });

  it('mostra um stepper por atributo, no valor padrão e com a descrição', async () => {
    const { root } = await open();
    const steppers = Array.from(root().querySelectorAll('dv-stepper'));
    expect(steppers.map((s) => s.querySelector('.stepper__label')?.textContent)).toEqual([
      'Força',
      'Agilidade',
    ]);
    expect(steppers.map((s) => s.querySelector('output')?.textContent)).toEqual(['2', '2']);
    expect(steppers[0]?.querySelector('.stepper__hint')?.textContent).toBe('Descrição de Força');
  });

  it('cada atributo diz o que ele move no sistema, e o que nada usa não diz nada', async () => {
    const { root } = await open();
    const uses = Array.from(root().querySelectorAll('.character__attribute')).map((a) =>
      a.querySelector('.character__uses')?.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(uses).toEqual(['Usado em: Lutar e vida máxima.', undefined]);
  });

  describe('total de pontos dos atributos (#92)', () => {
    const budgeted = (budget: number) => ({ ...rulesView(), attribute_budget: budget });
    const note = (root: () => HTMLElement) =>
      root().querySelector('.character__budget')?.textContent?.trim();
    const submitButton = (root: () => HTMLElement) =>
      root().querySelector('button[type="submit"]') as HTMLButtonElement;

    it('sem total no sistema a tela não fala de pontos e o botão fica livre', async () => {
      const { root } = await open();
      expect(note(root)).toBeUndefined();
      expect(submitButton(root).getAttribute('aria-disabled')).toBeNull();
    });

    it('com a soma no total, diz que tudo foi gasto e libera o botão', async () => {
      const { root } = await open(tableView(), ['ferreiro'], budgeted(4));
      expect(note(root)).toBe('Total de 4 pontos: tudo gasto.');
      expect(submitButton(root).getAttribute('aria-disabled')).toBeNull();
    });

    it('faltando pontos, abre os atributos, diz quantos faltam e trava o botão', async () => {
      const { root } = await open(tableView(), ['ferreiro'], budgeted(6));
      expect(note(root)).toBe('Total de 6 pontos: faltam gastar 2 pontos.');
      expect(root().querySelector('dv-disclosure details')?.hasAttribute('open')).toBe(true);
      expect(submitButton(root).getAttribute('aria-disabled')).toBe('true');
      expect(root().querySelector('#budget-reason')?.textContent).toContain('faltam gastar 2');
    });

    it('passando do total, diz quantos passam, e voltar ao total destrava', async () => {
      const { root, click } = await open(tableView(), ['ferreiro'], budgeted(4));
      await click('[aria-label="Aumentar Força"]');
      expect(note(root)).toBe('Total de 4 pontos: passa 1 ponto.');
      expect(submitButton(root).getAttribute('aria-disabled')).toBe('true');
      await click('[aria-label="Diminuir Agilidade"]');
      expect(note(root)).toBe('Total de 4 pontos: tudo gasto.');
      expect(submitButton(root).getAttribute('aria-disabled')).toBeNull();
    });

    it('com o botão travado, salvar não manda nada ao servidor', async () => {
      const { http, type, submit } = await open(tableView(), ['ferreiro'], budgeted(6));
      await type('input[type="text"]', 'João');
      await submit();
      http.expectNone(`/tables/${TABLE_ID}/commands`);
    });
  });

  it('o kit do autor aparece na tela, com a arma pelo nome, e no resumo da ficha', async () => {
    const rules = { ...rulesView(), starting_kit: ['corda', 'punhos'] };
    const { root } = await open(tableView(), ['ferreiro'], rules);
    const kit = root().querySelector('.character__kit') as HTMLElement;
    expect(kit.textContent).toContain('corda');
    expect(kit.textContent).toContain('Punhos');
    expect(kit.textContent).not.toContain('punhos');
    const preview = root().querySelector('.character__preview') as HTMLElement;
    expect(preview.textContent).toContain('Inventário');
    expect(preview.textContent).toContain('corda, Punhos');
  });

  it('sem kit a tela não fala de inventário', async () => {
    const { root } = await open();
    expect(root().querySelector('.character__kit')).toBeNull();
    expect(root().querySelector('.character__preview')?.textContent).not.toContain('Inventário');
  });

  it('manda a linha entrar com o id em slug, o nome e os atributos, e vai para a mesa', async () => {
    const { http, root, type, click, submit, settle, router } = await open();
    await type('input[type="text"]', 'João da Silva');
    await click('[aria-label="Aumentar Força"]');
    await click('[aria-label="Aumentar Força"]');
    await click('[aria-label="Diminuir Agilidade"]');
    expect(root().querySelectorAll('output')[0]?.textContent).toBe('4');
    await submit();
    const request = line(http);
    expect(request.request.body).toEqual({
      line: 'entrar joao-da-silva "João da Silva" FOR=4 AGI=1',
      revision: 3,
    });
    expect(request.request.headers.get('Authorization')).toBe('Bearer tk');
    request.flush({ revision: 4, events: [], text: '', status: 'active', turn_ended: false });
    await settle();
    await vi.waitFor(() => expect(router.url).toBe(`/mesa/${TABLE_ID}`));
    http.match(() => true);
  });

  it('o id ganha sufixo quando já existe outro personagem ou um NPC com ele', async () => {
    const table = tableView();
    table.state = {
      ...table.state,
      characters: {
        aria: {
          id: 'aria',
          name: 'Aria',
          attributes: {},
          hp: 1,
          max_hp: 1,
          resources: {},
          inventory: [],
          sheet: {},
        },
      },
    };
    const { http, type, submit } = await open(table, ['ferreiro']);
    await type('input[type="text"]', 'Aria');
    await submit();
    expect((line(http).request.body as { line: string }).line.startsWith('entrar aria-2 ')).toBe(
      true,
    );
  });

  it('um nome igual ao de um NPC da campanha também ganha sufixo', async () => {
    const { http, type, submit } = await open(tableView(), ['ferreiro']);
    await type('input[type="text"]', 'Ferreiro');
    await submit();
    expect(
      (line(http).request.body as { line: string }).line.startsWith('entrar ferreiro-2 '),
    ).toBe(true);
  });

  it('exige o nome e não chama a API sem ele', async () => {
    const { root, http, type, submit } = await open();
    await type('input[type="text"]', '');
    await submit();
    expect(root().textContent).toContain('Dê um nome ao personagem.');
    http.expectNone(`/tables/${TABLE_ID}/commands`);
  });

  it('o personagem nasce com o nome de quem joga, e o erro some ao digitar', async () => {
    const { root, type, submit } = await open();
    const field = () => root().querySelector('input[type="text"]') as HTMLInputElement;
    expect(field().value).toBe('Bia');
    await type('input[type="text"]', '');
    await submit();
    expect(root().textContent).toContain('Dê um nome ao personagem.');
    await type('input[type="text"]', 'B');
    expect(root().textContent).not.toContain('Dê um nome ao personagem.');
  });

  it('o resumo da ficha acompanha o nome e os atributos, e o botão leva à sala', async () => {
    const { root, click, type } = await open();
    const preview = () => root().querySelector('.character__preview') as HTMLElement;
    expect(preview().textContent).toContain('Bia');
    await click('[aria-label="Aumentar Força"]');
    await type('input[type="text"]', 'Dara');
    expect(preview().querySelector('h2')?.textContent).toBe('Dara');
    expect(root().querySelector('button[type="submit"]')?.textContent?.trim()).toBe(
      'Salvar e ir para a sala',
    );
  });

  it('os passos mostram que este é o segundo, e o aviso do mestre de IA é o último item do formulário', async () => {
    const { root } = await open(
      tableView({
        llm: { enabled: true, description: 'x', notice: 'Vai ao servidor.', secrets: false },
      }),
    );
    expect(root().querySelector('dv-steps li[aria-current="step"]')?.textContent).toContain(
      'Personagem',
    );
    const form = root().querySelector('form') as HTMLElement;
    const last = Array.from(form.querySelectorAll('dv-disclosure')).at(-1); // o formulário agora tem também "Ajustar atributos"
    expect(last?.textContent).toContain('O que o mestre de IA recebe');
  });

  it('"Restaurar padrão" só vale depois de mexer nos atributos', async () => {
    const { root, click } = await open();
    const restore = () => root().querySelector('button[type="button"]:not([aria-label])');
    expect(restore()?.getAttribute('aria-disabled')).toBe('true');
    await click('[aria-label="Aumentar Força"]');
    expect(restore()?.getAttribute('aria-disabled')).toBeNull();
  });

  it('"Restaurar padrão" desfaz o que foi mexido', async () => {
    const { root, click } = await open();
    await click('[aria-label="Aumentar Força"]');
    expect(root().querySelectorAll('output')[0]?.textContent).toBe('3');
    await click('button[type="button"]:not([aria-label])');
    expect(root().querySelectorAll('output')[0]?.textContent).toBe('2');
  });

  it('se a mesa andou (stale_revision) relê a revisão e tenta de novo, uma vez', async () => {
    const { http, type, submit, settle, router } = await open();
    await type('input[type="text"]', 'Ana');
    await submit();
    line(http).flush(
      { error: { code: 'stale_revision', message: 'a mesa mudou' } },
      { status: 409, statusText: 'Conflict' },
    );
    await settle();
    http.expectOne(`/tables/${TABLE_ID}`).flush(tableView({ revision: 9 }));
    await settle();
    const retry = line(http);
    expect((retry.request.body as { revision: number }).revision).toBe(9);
    retry.flush({ revision: 10, events: [], text: '', status: 'active', turn_ended: false });
    await settle();
    await vi.waitFor(() => expect(router.url).toBe(`/mesa/${TABLE_ID}`));
    http.match(() => true);
  });

  it('um erro do motor (command_refused) aparece e o formulário continua', async () => {
    const { root, http, type, submit, settle } = await open();
    await type('input[type="text"]', 'Ana');
    await submit();
    line(http).flush(
      { error: { code: 'command_refused', message: "'ana' já existe" } },
      { status: 422, statusText: 'x' },
    );
    await settle();
    expect(root().querySelector('[role="alert"]')?.textContent).toContain("'ana' já existe");
    expect(root().querySelector('form')).not.toBeNull();
  });

  it('mostra o aviso do LLM da mesa quando ele está ligado', async () => {
    const table = tableView({
      llm: {
        enabled: true,
        description: 'm em h',
        notice: 'O texto vai ao servidor de LLM m em h.',
        secrets: false,
      },
    });
    const { root } = await open(table);
    expect(root().textContent).toContain('O que o mestre de IA recebe');
    expect(root().textContent).toContain('O texto vai ao servidor de LLM m em h.');
  });

  it('sem LLM não há aviso', async () => {
    const { root } = await open();
    expect(root().textContent).not.toContain('mestre de IA');
  });

  it('quem já tem personagem vai direto para a mesa', async () => {
    const table = tableView({
      players: [{ id: 'p2', name: 'Bia', role: 'player', character_ids: ['bia'] }],
    });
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
    await vi.waitFor(() => expect(app.router.url).toBe(`/mesa/${TABLE_ID}`));
  });

  it('o anfitrião também cria personagem e pode pular', async () => {
    const table = tableView({ role: 'host', you: 'p1' });
    const { root } = await open(table);
    expect(root().textContent).toContain('Como anfitrião você também pode jogar.');
    expect(Array.from(root().querySelectorAll('a')).map((a) => a.getAttribute('href'))).toContain(
      `/mesa/${TABLE_ID}`,
    );
  });

  it('o anfitrião sai para as mesas da campanha, depois da opção de pular', async () => {
    const table = tableView({ role: 'host', you: 'p1' });
    const { root } = await open(table);
    const exit = root().querySelector('.dv-stage__task')?.lastElementChild;
    expect(exit?.getAttribute('href')).toBe(`/c/${table.campaign.id}/mesas`);
    expect(exit?.textContent).toContain('Voltar às mesas');
  });

  it('quem foi convidado sempre tem saída: Voltar ao início', async () => {
    const { root } = await open();
    const exit = root().querySelector('.dv-stage__task')?.lastElementChild;
    expect(exit?.getAttribute('href')).toBe('/');
    expect(exit?.textContent).toContain('Voltar ao início');
  });

  it('token inválido ou mesa que sumiu: mostra o erro e esquece a sessão', async () => {
    const app = await setup(url);
    app.session.save(TABLE_ID, {
      token: 'velho',
      playerId: 'p2',
      role: 'player',
      title: 'x',
      savedAt: 1,
    });
    const reject = { error: { code: 'unauthorized', message: 'token inválido' } };
    app.http.expectOne(`/tables/${TABLE_ID}`).flush(reject, { status: 401, statusText: 'x' });
    app.http.match(() => true).forEach((r) => r.flush(reject, { status: 401, statusText: 'x' }));
    await app.settle();
    expect(app.root().querySelector('[role="alert"]')?.textContent).toContain(
      'sessão nesta mesa expirou',
    );
    expect(app.session.get(TABLE_ID)).toBeNull();
    expect(app.root().querySelector('a[href="/"]')).not.toBeNull();
    const buttons = Array.from(app.root().querySelectorAll('button')).map((b) =>
      b.textContent?.trim(),
    );
    expect(buttons).not.toContain('Tentar de novo'); // sessão vencida não melhora tentando
  });

  it('falha de rede ao abrir oferece "Tentar de novo"', async () => {
    const app = await setup(url);
    app.session.save(TABLE_ID, {
      token: 'tk',
      playerId: 'p2',
      role: 'player',
      title: 'x',
      savedAt: 1,
    });
    app.http.expectOne(`/tables/${TABLE_ID}`).error(new ProgressEvent('error'));
    app.http.match(() => true).forEach((r) => r.error(new ProgressEvent('error')));
    await app.settle();
    const buttons = Array.from(app.root().querySelectorAll('button')).map((b) =>
      b.textContent?.trim(),
    );
    expect(buttons).toContain('Tentar de novo');
  });

  describe('campos da ficha', () => {
    const withFields = (): RulesView => ({
      ...rulesView(),
      sheet: [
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
    const done = { revision: 4, events: [], text: '', status: 'active', turn_ended: false };
    const sheetCall = (http: Awaited<ReturnType<typeof open>>['http']) =>
      http.expectOne(`/tables/${TABLE_ID}/characters/ana/sheet`);

    async function fill() {
      const app = await open(tableView(), ['ferreiro'], withFields());
      await app.type('input[type="text"]', 'Ana');
      const nick = app.root().querySelectorAll('input[type="text"]')[1] as HTMLInputElement;
      nick.value = 'Gato';
      nick.dispatchEvent(new Event('input'));
      await app.settle();
      return app;
    }

    it('mostra os campos que o autor definiu', async () => {
      const { root } = await open(tableView(), ['ferreiro'], withFields());
      expect(root().textContent).toContain('Alcunha');
    });

    it('depois do entrar grava o que foi escrito e só então vai para a mesa', async () => {
      const { http, submit, settle, router } = await fill();
      await submit();
      line(http).flush(done);
      await settle();
      const request = sheetCall(http);
      expect(request.request.method).toBe('PUT');
      expect(request.request.body).toEqual({ values: { alcunha: 'Gato' } });
      request.flush(done);
      await settle();
      await vi.waitFor(() => expect(router.url).toBe(`/mesa/${TABLE_ID}`));
      http.match(() => true);
    });

    it('sem nada escrito não chama a rota da ficha', async () => {
      const { http, type, submit, settle, router } = await open(
        tableView(),
        ['ferreiro'],
        withFields(),
      );
      await type('input[type="text"]', 'Ana');
      await submit();
      line(http).flush(done);
      await settle();
      await vi.waitFor(() => expect(router.url).toBe(`/mesa/${TABLE_ID}`));
      expect(http.match(() => true).some((r) => r.request.url.endsWith('/sheet'))).toBe(false);
    });

    it('se a ficha falha o personagem já existe: guarda o rascunho e oferece salvar de novo, sem repetir o entrar', async () => {
      const { http, root, submit, settle, router } = await fill();
      await submit();
      line(http).flush(done);
      await settle();
      expect(root().textContent).not.toContain('Salvar de novo'); // enquanto a ficha vai, nada pisca
      sheetCall(http).flush(
        { error: { code: 'command_refused', message: 'texto grande demais' } },
        { status: 422, statusText: 'x' },
      );
      await settle();
      expect(root().querySelector('[role="alert"]')?.textContent).toContain('Texto grande demais');
      expect(root().querySelector('[role="alert"]')?.textContent).toContain('já foi criado');
      expect(root().textContent).toContain('Salvar de novo');
      expect(root().querySelector('.character__created')?.textContent).toContain('já foi criado');
      expect(root().querySelector('dv-stepper')).toBeNull(); // nome e atributos já não valem: só a ficha é regravada
      expect(router.url).toBe(url);
      await submit();
      http.expectNone(`/tables/${TABLE_ID}/commands`);
      const retry = sheetCall(http);
      expect(retry.request.body).toEqual({ values: { alcunha: 'Gato' } });
      retry.flush(done);
      await settle();
      await vi.waitFor(() => expect(router.url).toBe(`/mesa/${TABLE_ID}`));
      http.match(() => true);
    });
  });

  describe('vida prevista', () => {
    const previews = (http: Awaited<ReturnType<typeof open>>['http']) =>
      http.match(`/tables/${TABLE_ID}/character-preview`);
    const summary = (root: () => HTMLElement) =>
      (root().querySelector('.character__preview') as HTMLElement).textContent ?? '';

    it('pergunta ao servidor a vida dos atributos do começo e mostra no resumo', async () => {
      const { http, root, settle } = await open();
      const [first] = previews(http);
      expect(first?.request.body).toEqual({ attributes: { FOR: 2, AGI: 2 } });
      expect(summary(root)).not.toContain('Vida');
      first?.flush({ max_hp: 10 });
      await settle();
      expect(summary(root)).toMatch(/Vida\s*10/);
    });

    it('refaz a pergunta ao mexer nos atributos e ignora a resposta velha', async () => {
      const { http, root, click, settle } = await open();
      const [initial] = previews(http);
      await click('[aria-label="Aumentar Força"]');
      const [fresh] = previews(http);
      expect(fresh?.request.body).toEqual({ attributes: { FOR: 3, AGI: 2 } });
      fresh?.flush({ max_hp: 12 });
      await settle();
      initial?.flush({ max_hp: 10 }); // a resposta da pergunta antiga chega depois
      await settle();
      expect(summary(root)).toMatch(/Vida\s*12/);
    });

    it('fórmula com dados: o resumo diz que a vida é sorteada', async () => {
      const { http, root, settle } = await open();
      previews(http)[0]?.flush({ max_hp: null });
      await settle();
      expect(summary(root)).toContain('sorteada');
    });

    it('se a pergunta falha, o resumo segue sem a vida e o formulário não é atrapalhado', async () => {
      const { http, root, settle } = await open();
      previews(http)[0]?.flush(
        { error: { code: 'internal', message: 'x' } },
        { status: 500, statusText: 'x' },
      );
      await settle();
      expect(summary(root)).not.toContain('Vida');
      expect(root().querySelector('form')).not.toBeNull();
    });
  });
});

describe('Personagem: usar um da biblioteca', () => {
  const BIA = {
    id: 'lib1',
    name: 'Dara',
    system_id: 'default',
    attributes: { FOR: 4, AGI: 1 },
    sheet: { alcunha: 'Gato' },
    inventory: ['mapa', 'espada'],
    origin_title: 'A Sombra do Vale',
    updated_at: 1,
  };
  const FIT = {
    name: 'Dara',
    attributes: { FOR: 4, AGI: 1 },
    sheet: { alcunha: 'Gato' },
    inventory: ['mapa'],
    left_out: ["'espada' é uma arma do sistema: ela vem do kit, do anfitrião ou de uma regra."],
  };

  async function open(account = true, library: unknown[] = [BIA]) {
    const app = await setup(`/mesa/${TABLE_ID}/personagem`);
    app.session.save(TABLE_ID, {
      token: account ? null : 'tk',
      playerId: 'p2',
      role: 'player',
      title: 'x',
      savedAt: 1,
    });
    app.http.expectOne(`/tables/${TABLE_ID}`).flush(tableView());
    app.http.expectOne(`/tables/${TABLE_ID}/rules`).flush(rulesView());
    app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView(['ferreiro']));
    await app.settle();
    if (account) {
      app.http.expectOne('/accounts/me/characters').flush(library);
    } else {
      app.http.expectNone('/accounts/me/characters');
    }
    await app.settle();
    return app;
  }

  async function choose(app: Awaited<ReturnType<typeof open>>) {
    const select = app.root().querySelector('select') as HTMLSelectElement;
    select.value = 'lib1';
    select.dispatchEvent(new Event('change'));
    await app.settle();
    (
      Array.from(app.root().querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Usar este personagem'),
      ) as HTMLButtonElement
    ).click();
    await app.settle();
  }

  it('quem joga como convidado não vê a biblioteca', async () => {
    const app = await open(false);
    expect(app.root().textContent).not.toContain('Usar um da biblioteca');
  });

  it('biblioteca vazia: nada a oferecer', async () => {
    const app = await open(true, []);
    expect(app.root().textContent).not.toContain('Usar um da biblioteca');
  });

  it('escolher pede o encaixe, preenche o formulário e diz o que ficou de fora, sem criar nada', async () => {
    const app = await open();
    await choose(app);
    const fit = app.http.expectOne('/accounts/me/characters/lib1/fit');
    expect(fit.request.body).toEqual({ table_id: TABLE_ID });
    fit.flush(FIT);
    await app.settle();
    app.http
      .match((r) => r.url.endsWith('/character-preview'))
      .forEach((r) => r.flush({ max_hp: 8 }));
    await app.settle();
    const name = app.root().querySelector('input[type="text"]') as HTMLInputElement;
    expect(name.value).toBe('Dara');
    expect(app.root().querySelectorAll('output')[0]?.textContent).toBe('4');
    expect(app.root().textContent).toContain('Ficou de fora');
    expect(app.root().textContent).toContain('arma do sistema');
    app.http.expectNone(`/tables/${TABLE_ID}/commands`);
  });

  it('salvar cria pelo entrar, grava a ficha e guarda os itens depois do kit', async () => {
    const app = await open();
    await choose(app);
    app.http.expectOne('/accounts/me/characters/lib1/fit').flush(FIT);
    await app.settle();
    app.http
      .match((r) => r.url.endsWith('/character-preview'))
      .forEach((r) => r.flush({ max_hp: 8 }));
    await app.settle();
    await app.submit();
    const enter = app.http.expectOne(`/tables/${TABLE_ID}/commands`);
    expect(enter.request.body).toEqual({ line: 'entrar dara "Dara" FOR=4 AGI=1', revision: 3 });
    enter.flush({ revision: 4, events: [], text: '', status: 'active', turn_ended: false });
    await app.settle();
    const done = { revision: 5, events: [], text: '', status: 'active', turn_ended: false };
    const sheet = app.http.expectOne(`/tables/${TABLE_ID}/characters/dara/sheet`);
    expect(sheet.request.body).toEqual({ values: { alcunha: 'Gato' } });
    sheet.flush(done);
    await app.settle();
    const after = tableView();
    after.state = {
      ...after.state,
      characters: {
        dara: {
          id: 'dara',
          name: 'Dara',
          attributes: {},
          hp: 6,
          max_hp: 8,
          resources: {},
          inventory: ['corda'],
          sheet: {},
        },
      },
    };
    app.http.expectOne(`/tables/${TABLE_ID}`).flush(after);
    await app.settle();
    const bag = app.http.expectOne(`/tables/${TABLE_ID}/characters/dara/inventory`);
    expect(bag.request.body).toEqual({ items: ['corda', 'mapa'] });
    bag.flush(done);
    await app.settle();
    app.http.match(() => true);
  });

  it('a recusa do encaixe aparece e o formulário continua como estava', async () => {
    const app = await open();
    await choose(app);
    app.http
      .expectOne('/accounts/me/characters/lib1/fit')
      .flush(
        { error: { code: 'library_not_found', message: 'm' } },
        { status: 404, statusText: 'x' },
      );
    await app.settle();
    expect(app.root().textContent).toContain('já não está na sua biblioteca');
    expect((app.root().querySelector('input[type="text"]') as HTMLInputElement).value).toBe('Bia');
  });

  async function createFromLibrary(app: Awaited<ReturnType<typeof open>>, inventory: string[]) {
    await choose(app);
    app.http.expectOne('/accounts/me/characters/lib1/fit').flush(FIT);
    await app.settle();
    app.http
      .match((r) => r.url.endsWith('/character-preview'))
      .forEach((r) => r.flush({ max_hp: 8 }));
    await app.settle();
    await app.submit();
    app.http
      .expectOne(`/tables/${TABLE_ID}/commands`)
      .flush({ revision: 4, events: [], text: '', status: 'active', turn_ended: false });
    await app.settle();
    app.http
      .expectOne(`/tables/${TABLE_ID}/characters/dara/sheet`)
      .flush({ revision: 5, events: [], text: '', status: 'active', turn_ended: false });
    await app.settle();
    const after = tableView();
    after.state = {
      ...after.state,
      characters: {
        dara: {
          id: 'dara',
          name: 'Dara',
          attributes: {},
          hp: 6,
          max_hp: 8,
          resources: {},
          inventory,
          sheet: {},
        },
      },
    };
    app.http.expectOne(`/tables/${TABLE_ID}`).flush(after);
    await app.settle();
  }

  it('itens que já estão no inventário não geram chamada', async () => {
    const app = await open();
    await createFromLibrary(app, ['corda', 'mapa']);
    app.http.expectNone(`/tables/${TABLE_ID}/characters/dara/inventory`);
    await vi.waitFor(() => expect(app.router.url).toBe(`/mesa/${TABLE_ID}`));
    app.http.match(() => true);
  });

  it('só envia o que cabe no teto de 30 itens junto com o kit', async () => {
    const app = await open();
    const full = Array.from({ length: 29 }, (_, n) => `kit ${n}`);
    await createFromLibrary(app, full);
    const bag = app.http.expectOne(`/tables/${TABLE_ID}/characters/dara/inventory`);
    expect((bag.request.body as { items: string[] }).items).toEqual([...full, 'mapa']);
    app.http.match(() => true);
  });

  it('se o servidor recusa os itens, a pessoa segue para a mesa com o aviso', async () => {
    const app = await open();
    await createFromLibrary(app, ['corda']);
    app.http
      .expectOne(`/tables/${TABLE_ID}/characters/dara/inventory`)
      .flush(
        { error: { code: 'command_refused', message: 'recusado' } },
        { status: 422, statusText: 'x' },
      );
    await app.settle();
    await vi.waitFor(() => expect(app.router.url).toBe(`/mesa/${TABLE_ID}`));
    expect(document.body.textContent).toContain('Os itens da biblioteca não foram guardados');
    app.http.match(() => true);
  });

  it('a biblioteca que não abre explica e deixa criar do zero', async () => {
    const app = await setup(`/mesa/${TABLE_ID}/personagem`);
    app.session.save(TABLE_ID, {
      token: null,
      playerId: 'p2',
      role: 'player',
      title: 'x',
      savedAt: 1,
    });
    app.http.expectOne(`/tables/${TABLE_ID}`).flush(tableView());
    app.http.expectOne(`/tables/${TABLE_ID}/rules`).flush(rulesView());
    app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView(['ferreiro']));
    await app.settle();
    app.http
      .expectOne('/accounts/me/characters')
      .flush({ error: { code: 'internal', message: 'm' } }, { status: 500, statusText: 'x' });
    await app.settle();
    expect(app.root().textContent).toContain('Você ainda pode criar do zero');
    expect(app.root().querySelector('input[type="text"]')).not.toBeNull();
  });

  it('mesa aberta pelo endereço, sem assento guardado no navegador, também oferece a biblioteca', async () => {
    const app = await setup(`/mesa/${TABLE_ID}/personagem`);
    app.http.expectOne(`/tables/${TABLE_ID}`).flush(tableView());
    app.http.expectOne(`/tables/${TABLE_ID}/rules`).flush(rulesView());
    app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView(['ferreiro']));
    await app.settle();
    app.http.expectOne('/accounts/me/characters').flush([BIA]);
    await app.settle();
    expect(app.root().textContent).toContain('Usar um da biblioteca');
  });
});
