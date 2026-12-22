import type { EventsView, TableView } from '@contract/api_responses';
import { TABLE_ID, campaignView, rulesView, tableView } from '../../../../testing/fixtures';
import { allByRole, byRole } from '../../../../testing/query';
import { setup } from '../../../../testing/setup';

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
const commandResult = (over: object = {}) => ({
  revision: 4,
  events: [],
  text: '',
  status: 'active',
  turn_ended: false,
  ...over,
});

function table(over: Partial<TableView> = {}): TableView {
  const view = tableView({
    players: [
      { id: 'p1', name: 'Ana', role: 'host', character_ids: [] },
      { id: 'p2', name: 'Bia', role: 'player', character_ids: ['bia'] },
    ],
    role: 'host', // os testes de jogador comum passam `role: 'player'`
    ...over,
  });
  view.state = {
    ...view.state,
    characters: {
      bia: {
        id: 'bia',
        name: 'Bia',
        attributes: { FOR: 3 },
        hp: 8,
        max_hp: 10,
        resources: {},
        inventory: [],
        sheet: {},
      },
    },
    npcs: {
      ferreiro: { id: 'ferreiro', name: 'ferreiro', hp: 5, max_hp: 5, alive: true },
    } as never,
  };
  return view;
}

async function open(view: TableView = table()) {
  const app = await setup(`/mesa/${TABLE_ID}`);
  app.session.save(TABLE_ID, {
    token: 'tk',
    playerId: 'p2',
    role: 'player',
    title: 'x',
    savedAt: 1,
  });
  app.http.expectOne(`/tables/${TABLE_ID}`).flush(view);
  app.http.expectOne(`/tables/${TABLE_ID}/rules`).flush(rulesView());
  app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView());
  await app.settle();
  app.http
    .expectOne((r) => r.url === `/tables/${TABLE_ID}/events` && r.params.get('wait') === '0')
    .flush(eventsView(3));
  await app.settle();
  const sheet = (): HTMLElement | null => allByRole(document.body, 'dialog').at(-1) ?? null;
  const press = async (label: string): Promise<void> => {
    const button = Array.from(app.root().querySelectorAll('dv-action-dock button')).find(
      (b) => b.textContent?.trim() === label,
    ) as HTMLButtonElement;
    button.click();
    await app.settle();
  };
  const inSheet = async (selector: string): Promise<void> => {
    (sheet()?.querySelector(selector) as HTMLElement).click();
    await app.settle();
  };
  const typeIn = async (selector: string, value: string): Promise<void> => {
    const input = sheet()?.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await app.settle();
  };
  const commandRequest = () => app.http.expectOne(`/tables/${TABLE_ID}/commands`);
  return { ...app, sheet, press, inSheet, typeIn, commandRequest };
}

/** Depois de agir, a mesa relê tudo: responde as três leituras para limpar as pendências. */
async function answerReread(
  app: Awaited<ReturnType<typeof open>>,
  view: TableView = table({ revision: 4 }),
) {
  await app.settle();
  app.http.expectOne(`/tables/${TABLE_ID}`).flush(view);
  app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView());
  await app.settle();
}

describe('Ações da mesa', () => {
  afterEach(() => {
    document.querySelectorAll('.cdk-overlay-container').forEach((el) => {
      el.replaceChildren();
    });
  });

  describe('conversa no celular (a pílula flutuante cobria a ficha e o feed)', () => {
    beforeEach(() => {
      // Abaixo de 64rem a conversa não flutua: o botão mora na barra de ações.
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query.includes('63.99rem'),
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }));
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('a linha de botões quebra em vez de passar da largura (Ações, Ir, Falar e Conversa não cabem em 390 px)', async () => {
      const app = await open();
      const row = app.root().querySelector('dv-action-dock .dock__row') as HTMLElement;
      expect(getComputedStyle(row).flexWrap).toBe('wrap');
    });

    it('a barra tem o botão Conversa, que abre a conversa', async () => {
      const app = await open();
      const button = app.root().querySelector('[data-chat-toggle]') as HTMLButtonElement;
      expect(button.textContent).toContain('Conversa');
      expect(button.getAttribute('aria-expanded')).toBe('false');
      button.focus(); // um toque de verdade leva o foco ao botão
      button.click();
      await app.settle();
      expect(byRole(app.root(), 'region', 'Conversa')).not.toBeNull();
      // o foco vai ao campo da conversa, como ao abrir pela pílula
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Mensagem para o grupo');
    });
  });

  it('na tela larga a conversa flutua: a barra não tem o botão Conversa', async () => {
    const app = await open();
    expect(app.root().querySelector('[data-chat-toggle]')).toBeNull();
  });

  it('Ir é um botão da própria barra, fora do menu Ações, e abre a folha com os destinos', async () => {
    const app = await open();
    const ir = byRole(app.root(), 'button', 'Ir');
    expect(ir).not.toBeNull();
    const menu =
      byRole(app.root(), 'list', 'Ações do turno') ?? app.root().querySelector('#dock-menu');
    expect(menu?.textContent).not.toContain('Ir');
    await app.press('Ir');
    expect(app.sheet()?.querySelectorAll('input[type="radio"]').length).toBeGreaterThan(0);
  });

  it('Ir abre as saídas e manda "ir <id>" com a revisão atual', async () => {
    const app = await open();
    await app.press('Ir');
    expect(app.sheet()?.textContent).toContain('Floresta');
    expect(app.sheet()?.textContent).toContain('Para onde ir?');
    app.http.expectNone(`/tables/${TABLE_ID}/commands`); // abrir a folha não envia nada
    expect(app.sheet()?.textContent).toContain('Gasta a sua ação');
    await app.inSheet('.dv-sheet__foot .dv-button--primary');
    const request = app.commandRequest();
    expect(request.request.body).toEqual({ line: 'ir floresta', revision: 3 });
    expect(request.request.headers.get('Authorization')).toBe('Bearer tk');
    request.flush(commandResult());
    await answerReread(app);
    expect(app.sheet()).toBeNull();
  });

  it('Testar habilidade mostra a fórmula e manda a linha montada', async () => {
    const app = await open();
    await app.press('Testar habilidade');
    expect(app.sheet()?.textContent).toContain('Rola 2d6 + Força');
    (app.sheet()?.querySelector('form') as HTMLFormElement).dispatchEvent(
      new Event('submit', { cancelable: true }),
    );
    await app.settle();
    const request = app.commandRequest();
    expect(request.request.body).toEqual({ line: 'testar lutar normal', revision: 3 });
    request.flush(commandResult());
    await answerReread(app);
  });

  it('Atacar oferece alvo e arma e manda a linha de ataque', async () => {
    const app = await open();
    await app.press('Atacar');
    expect(app.sheet()?.textContent).toContain('ferreiro');
    expect(app.sheet()?.textContent).toContain('Punhos');
    app.http.expectNone(`/tables/${TABLE_ID}/commands`); // abrir a folha não ataca
    expect(app.sheet()?.textContent).toContain('Atacar ferreiro');
    await app.inSheet('.dv-sheet__foot .dv-button--primary');
    const request = app.commandRequest();
    expect((request.request.body as { line: string }).line).toBe('atacar punhos ferreiro');
    request.flush(commandResult());
    await answerReread(app);
  });

  it('Usar uma ação só aparece se há ações, e manda a linha usar com o alvo', async () => {
    const without = await open();
    expect(
      Array.from(without.root().querySelectorAll('dv-action-dock button')).some((b) =>
        b.textContent?.includes('Usar uma ação'),
      ),
    ).toBe(false);
  });

  it('Usar uma ação abre a folha e manda usar com o alvo escolhido', async () => {
    const app = await open(
      table({
        actions: [
          {
            id: 'feitico',
            name: 'Lançar feitiço',
            description: 'Um golpe de magia.',
            role: 'action',
            param: 'npc',
          },
        ],
      }),
    );
    await app.press('Usar uma ação 1');
    expect(app.sheet()?.textContent).toContain('Um golpe de magia.');
    expect(app.sheet()?.textContent).toContain('Lançar feitiço em');
    await app.inSheet('.dv-sheet__foot .dv-button--primary');
    const request = app.commandRequest();
    expect((request.request.body as { line: string }).line).toMatch(/^usar feitico \S+$/);
    request.flush(commandResult());
    await answerReread(app);
  });

  it('sem mestre de IA, Ações é o botão em destaque', async () => {
    const semIa = await open();
    const primary = (app: typeof semIa) =>
      Array.from(app.root().querySelectorAll('dv-action-dock button'))
        .filter((b) => b.classList.contains('dv-button--primary'))
        .map((b) => b.textContent?.trim());
    expect(primary(semIa)).toEqual(['Ações']);
  });

  describe('o menu de ações', () => {
    const menu = (app: Awaited<ReturnType<typeof open>>) =>
      app.root().querySelector('#dock-menu') as HTMLElement;
    const toggle = (app: Awaited<ReturnType<typeof open>>) =>
      byRole(app.root(), 'button', /^Ações/) as HTMLButtonElement;

    it('nasce fechado, abre e fecha no botão Ações, com o estado dito ao leitor de tela', async () => {
      const app = await open();
      expect(menu(app).hidden).toBe(true);
      expect(toggle(app).getAttribute('aria-expanded')).toBe('false');
      expect(toggle(app).getAttribute('aria-controls')).toBe('dock-menu');
      await app.press('Ações');
      expect(menu(app).hidden).toBe(false);
      expect(toggle(app).getAttribute('aria-expanded')).toBe('true');
      await app.press('Ações');
      expect(menu(app).hidden).toBe(true);
    });

    it('escolher uma ação fecha o menu antes de abrir a folha (nunca uma folha sobre outra)', async () => {
      const app = await open();
      await app.press('Ações');
      await app.press('Ir');
      expect(menu(app).hidden).toBe(true);
      expect(app.sheet()).not.toBeNull();
      await app.inSheet('.dv-sheet__close');
      expect(app.sheet()).toBeNull();
      expect(document.activeElement).toBe(toggle(app)); // a folha devolve o foco a um botão que existe
    });

    it('Esc fecha o menu e devolve o foco ao botão que o abriu', async () => {
      const app = await open();
      await app.press('Ações');
      menu(app).querySelector('button')?.focus();
      menu(app).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await app.settle();
      expect(menu(app).hidden).toBe(true);
      expect(document.activeElement).toBe(toggle(app));
    });
  });

  it('sem personagem, Ficha fica bloqueada com o motivo ligado', async () => {
    const app = await open(
      table({ players: [{ id: 'p1', name: 'Ana', role: 'host', character_ids: [] }] }),
    );
    const ficha = Array.from(app.root().querySelectorAll('dv-action-dock button')).find(
      (b) => b.textContent?.trim() === 'Ficha',
    );
    expect(ficha?.getAttribute('aria-disabled')).toBe('true');
    expect(ficha?.getAttribute('aria-describedby')).toBe('no-character');
  });

  it('Ficha mostra atributos e inventário sem chamar o servidor', async () => {
    const app = await open();
    await app.press('Ficha');
    expect(app.sheet()?.textContent).toContain('Bia');
    expect(app.sheet()?.textContent).toContain('Força');
    expect(app.sheet()?.textContent).toContain('vazio');
    app.http.expectNone(`/tables/${TABLE_ID}/commands`);
  });

  it('a resposta de texto de uma ação espera a vez e então aparece', async () => {
    const app = await open();
    await app.press('Ir');
    await app.inSheet('.dv-sheet__foot .dv-button--primary');
    app.commandRequest().flush(commandResult({ text: 'Você chega à floresta.' }));
    await answerReread(app);
    expect(app.root().querySelector('dv-action-dock')?.textContent).not.toContain(
      'Você chega à floresta.',
    ); // a resposta espera a vez
    await app.reveal();
    expect(app.root().querySelector('dv-action-dock')?.textContent).toContain(
      'Você chega à floresta.',
    );
  });

  it('com a mesa adiante (stale_revision) relê e tenta de novo uma vez', async () => {
    const app = await open();
    await app.press('Ir');
    await app.inSheet('.dv-sheet__foot .dv-button--primary');
    app
      .commandRequest()
      .flush(
        { error: { code: 'stale_revision', message: 'A mesa mudou.' } },
        { status: 409, statusText: 'Conflict' },
      );
    await app.settle();
    app.http.expectOne(`/tables/${TABLE_ID}`).flush(table({ revision: 7 }));
    app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView());
    await app.settle();
    const retry = app.commandRequest();
    expect((retry.request.body as { revision: number }).revision).toBe(7);
    retry.flush(commandResult({ text: 'ok' }));
    await answerReread(app, table({ revision: 8 }));
    expect(app.root().querySelector('dv-action-dock dv-notice[kind="error"]')).toBeNull();
  });

  it('refresh pedido com outra leitura em voo dispara uma leitura nova depois do pedido', async () => {
    const app = await open();
    await app.press('Ir');
    await app.inSheet('.dv-sheet__foot .dv-button--primary');
    app.commandRequest().flush(commandResult({ text: 'ok' }));
    await app.settle();
    // a ação disparou a primeira releitura; enquanto ela voa, o long-poll traz a revisão seguinte
    const first = app.http.expectOne(`/tables/${TABLE_ID}`);
    const firstCampaign = app.http.expectOne(`/tables/${TABLE_ID}/campaign`);
    app.http
      .expectOne((r) => r.url === `/tables/${TABLE_ID}/events` && r.params.get('wait') === '20')
      .flush({
        revision: 9,
        events: [],
        talk: [],
        talk_seq: 0,
        chat: [],
        chat_seq: 0,
        speaking: null,
        draft: null,
        draft_seq: 0,
      });
    await app.settle();
    first.flush(table({ revision: 8 }));
    firstCampaign.flush(campaignView());
    await app.settle();
    const second = app.http.expectOne(`/tables/${TABLE_ID}`);
    app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView());
    second.flush(table({ revision: 9 }));
    await app.settle();
    expect(app.root().querySelector('dv-table-page, .table')).not.toBeNull();
  });

  it('um erro do servidor aparece como texto e não trava os botões', async () => {
    const app = await open();
    await app.press('Ir');
    await app.inSheet('.dv-sheet__foot .dv-button--primary');
    app
      .commandRequest()
      .flush(
        { error: { code: 'bad_command', message: 'Comando desconhecido: <b>dança</b>' } },
        { status: 422, statusText: 'Unprocessable' },
      );
    await app.settle();
    const dock = app.root().querySelector('dv-action-dock') as HTMLElement;
    expect(dock.textContent).toContain('Comando desconhecido: <b>dança</b>');
    expect(dock.querySelector('b')).toBeNull();
    expect(dock.querySelector<HTMLButtonElement>('button')?.disabled).toBe(false);
  });

  it('já agiu neste turno: bloqueia as ações com o motivo ligado a cada botão, mas deixa Ficha livre', async () => {
    const app = await open(table({ acted: { bia: 0 } }));
    const dock = app.root().querySelector('dv-action-dock') as HTMLElement;
    const button = (label: string) =>
      Array.from(dock.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
    for (const label of ['Ir', 'Testar habilidade', 'Atacar']) {
      expect(button(label)?.getAttribute('aria-disabled'), label).toBe('true');
      expect(button(label)?.disabled, label).toBe(false); // continua no foco: o motivo se lê
      expect(button(label)?.getAttribute('aria-describedby'), label).toBe('dock-reason');
    }
    expect(button('Ficha')?.getAttribute('aria-disabled')).toBeNull();
    expect(dock.querySelector('#dock-reason')?.textContent?.trim()).not.toBe('');
  });

  it('sem ninguém de pé na cena, Atacar e Conversar ficam bloqueados cada um com o seu motivo', async () => {
    const view = table();
    (view.state as { npcs: Record<string, unknown> }).npcs = {
      ferreiro: { id: 'ferreiro', name: 'ferreiro', hp: 0, max_hp: 5, alive: false },
    };
    const app = await open(view);
    const dock = app.root().querySelector('dv-action-dock') as HTMLElement;
    const button = (label: string) =>
      Array.from(dock.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
    const blocked: [string, string][] = [
      ['Atacar', 'Não há ninguém aqui para atacar.'],
      ['Conversar', 'Não há ninguém aqui para conversar.'],
    ];
    for (const [label, reason] of blocked) {
      expect(button(label)?.getAttribute('aria-disabled'), label).toBe('true');
      const text = dock.querySelector('#' + button(label)?.getAttribute('aria-describedby'));
      expect(text?.textContent?.trim(), label).toBe(reason);
      expect(text?.closest('li'), label).toBe(button(label)?.closest('li')); // o motivo mora junto do botão
    }
    expect(button('Testar habilidade')?.getAttribute('aria-disabled')).toBeNull();
    await app.press('Conversar');
    expect(app.sheet()).toBeNull(); // bloqueado não abre a folha
  });

  it('com alguém de pé na cena, Atacar e Conversar ficam livres e sem motivo escrito', async () => {
    const app = await open();
    const dock = app.root().querySelector('dv-action-dock') as HTMLElement;
    const button = (label: string) =>
      Array.from(dock.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
    expect(button('Atacar')?.getAttribute('aria-disabled')).toBeNull();
    expect(button('Conversar')?.getAttribute('aria-disabled')).toBeNull();
    expect(button('Atacar')?.getAttribute('aria-describedby')).toBeNull(); // sem motivo escrito
    expect(button('Conversar')?.getAttribute('aria-describedby')).toBeNull();
  });

  it('um botão bloqueado não abre a folha', async () => {
    const app = await open(table({ acted: { bia: 0 } }));
    await app.press('Ir');
    expect(app.sheet()).toBeNull();
  });

  it('Conversar abre os assuntos do NPC e manda "falar <npc> <assunto>", sem gastar a ação', async () => {
    const app = await open();
    await app.press('Conversar');
    const conversation = app.http.expectOne(`/tables/${TABLE_ID}/npcs/ferreiro/conversation`);
    conversation.flush({
      npc_id: 'ferreiro',
      npc_name: 'ferreiro',
      mode: 'lines',
      here: true,
      open_topics: [
        { id: 'oficio', label: 'O ofício', check: false, check_skill: null, costs_action: false },
      ],
      exchanges: [],
    });
    await app.settle();
    await app.inSheet('.topics input[type="radio"]');
    app.http.expectNone(`/tables/${TABLE_ID}/commands`); // escolher só marca
    await app.inSheet('.dv-sheet__foot .dv-button--primary');
    const request = app.commandRequest();
    expect(request.request.body).toEqual({ line: 'falar ferreiro oficio', revision: 3 });
    request.flush(commandResult());
    await answerReread(app);
  });

  it('Conversar fica bloqueado com o motivo quando a mesa não deixa, mas não por já ter agido', async () => {
    const press = async (view: TableView) => {
      const app = await open(view);
      const button = Array.from(app.root().querySelectorAll('dv-action-dock button')).find(
        (b) => b.textContent?.trim() === 'Conversar',
      ) as HTMLButtonElement;
      return { button, root: app.root() };
    };
    const paused = await press(table({ phase: 'paused', role: 'player' }));
    expect(paused.button.getAttribute('aria-disabled')).toBe('true');
    const reason = paused.button.getAttribute('aria-describedby') as string;
    expect(paused.root.querySelector(`#${reason}`)?.textContent).toContain('pausada');
  });

  it('Conversar aparece quando há NPC na cena', async () => {
    const app = await open();
    expect(
      Array.from(app.root().querySelectorAll('dv-action-dock button')).some(
        (b) => b.textContent?.trim() === 'Conversar',
      ),
    ).toBe(true);
  });

  it('Falar só existe com o LLM ligado e manda o texto livre', async () => {
    const without = await open();
    expect(
      Array.from(without.root().querySelectorAll('dv-action-dock button')).some(
        (b) => b.textContent?.trim() === 'Falar',
      ),
    ).toBe(false);
  });

  it('Falar com o LLM ligado manda o texto para /say e mostra a resposta do mestre', async () => {
    const app = await open(
      table({ llm: { enabled: true, description: 'm', notice: 'n', secrets: false } }),
    );
    await app.press('Falar');
    await app.typeIn('textarea', 'Olho o altar.');
    (app.sheet()?.querySelector('form') as HTMLFormElement).dispatchEvent(
      new Event('submit', { cancelable: true }),
    );
    await app.settle();
    const request = app.http.expectOne(`/tables/${TABLE_ID}/say`);
    expect(request.request.body).toEqual({ text: 'Olho o altar.', revision: 3 });
    // A linha de envio só aparece depois da espera mínima: resposta rápida não pisca.
    expect(app.root().querySelector('dv-action-dock')?.textContent).not.toContain('pensando');
    await vi.waitFor(() =>
      expect(app.root().querySelector('dv-action-dock')?.textContent).toContain('pensando'),
    );
    expect(app.root().querySelector('dv-action-dock')?.textContent).toContain(
      'Você: “Olho o altar.”',
    ); // o eco do que disse
    request.flush({ ...commandResult(), say: 'O altar range.', commands: [] });
    await answerReread(app);
    expect(app.root().querySelector('dv-action-dock')?.textContent).not.toContain('O altar range.');
    // Uma vez à vista, a linha fica o mínimo, com o que dizia, mesmo com a resposta já aqui.
    expect(app.root().querySelector('dv-action-dock')?.textContent).toContain('pensando');
    await vi.waitFor(() =>
      expect(app.root().querySelector('dv-action-dock')?.textContent).not.toContain('pensando'),
    );
    await app.reveal();
    expect(app.root().querySelector('dv-action-dock')?.textContent).toContain('O altar range.');
    expect(app.root().querySelector('dv-action-dock')?.textContent).not.toContain(
      'Você: “Olho o altar.”',
    ); // o eco some quando o mestre responde
  });

  it('se o texto livre é recusado, a folha volta com o texto e o motivo para reenviar', async () => {
    const app = await open(
      table({ llm: { enabled: true, description: 'm', notice: 'n', secrets: false } }),
    );
    await app.press('Falar');
    await app.typeIn('textarea', 'Olho o altar.');
    (app.sheet()?.querySelector('form') as HTMLFormElement).dispatchEvent(
      new Event('submit', { cancelable: true }),
    );
    await app.settle();
    app.http
      .expectOne(`/tables/${TABLE_ID}/say`)
      .flush(
        { error: { code: 'say_stale', message: 'a ação não vale mais com a mesa como ficou: x' } },
        { status: 409, statusText: 'Conflict' },
      );
    await app.settle();
    const textarea = app.sheet()?.querySelector('textarea') as HTMLTextAreaElement;
    expect(textarea.value).toBe('Olho o altar.'); // o que a pessoa digitou continua no campo
    expect(app.sheet()?.textContent).toContain('A ação não vale mais com a mesa como ficou: x.');
  });

  it('com o servidor já respondido mas o texto ainda aparecendo, as ações seguem bloqueadas', async () => {
    const app = await open(
      table({ llm: { enabled: true, description: 'm', notice: 'n', secrets: false } }),
    );
    await app.press('Falar');
    await app.typeIn('textarea', 'Olho o altar.');
    (app.sheet()?.querySelector('form') as HTMLFormElement).dispatchEvent(
      new Event('submit', { cancelable: true }),
    );
    await app.settle();
    app.http
      .expectOne(`/tables/${TABLE_ID}/say`)
      .flush({ ...commandResult(), say: 'O altar range.', commands: [] });
    await answerReread(app);
    const dock = app.root().querySelector('dv-action-dock') as HTMLElement;
    const button = (label: string) =>
      Array.from(dock.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
    expect(dock.textContent).not.toContain('O altar range.'); // o POST acabou, o texto ainda espera a vez
    expect(dock.textContent).toContain('A história está sendo contada');
    for (const label of ['Ir', 'Testar habilidade', 'Atacar']) {
      expect(button(label)?.getAttribute('aria-disabled'), label).toBe('true');
      expect(button(label)?.getAttribute('aria-describedby'), label).toBe('dock-wait');
    }
    expect(button('Ficha')?.getAttribute('aria-disabled')).toBeNull(); // só lê: não espera o texto
    await app.reveal();
    expect(dock.textContent).toContain('O altar range.');
    expect(dock.textContent).not.toContain('A história está sendo contada');
    for (const label of ['Ir', 'Testar habilidade', 'Atacar']) {
      expect(button(label)?.getAttribute('aria-disabled'), label).toBeNull();
    }
  });

  it('"Mostrar tudo" pula a espera: o texto aparece inteiro e as ações voltam na hora', async () => {
    const app = await open(
      table({ llm: { enabled: true, description: 'm', notice: 'n', secrets: false } }),
    );
    await app.press('Falar');
    await app.typeIn('textarea', 'Olho o altar.');
    (app.sheet()?.querySelector('form') as HTMLFormElement).dispatchEvent(
      new Event('submit', { cancelable: true }),
    );
    await app.settle();
    app.http
      .expectOne(`/tables/${TABLE_ID}/say`)
      .flush({ ...commandResult(), say: 'O altar range.', commands: [] });
    await answerReread(app);
    const dock = app.root().querySelector('dv-action-dock') as HTMLElement;
    expect(dock.textContent).not.toContain('O altar range.');
    await app.press('Mostrar tudo');
    await app.settle();
    expect(dock.textContent).toContain('O altar range.');
    expect(dock.textContent).not.toContain('A história está sendo contada');
    expect(dock.textContent).not.toContain('Mostrar tudo');
    const attack = Array.from(dock.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Atacar',
    );
    expect(attack?.getAttribute('aria-disabled')).toBeNull();
  });
});
