import { By } from '@angular/platform-browser';
import type { RulesView, TableView } from '@contract/api_responses';
import { TABLE_ID, hostCampaign, hostState, rulesView, tableView } from '../../../testing/fixtures';
import { setup } from '../../../testing/setup';
import { TableStore } from '../table.store';
import { allByRole, byRole } from '../../../testing/query';

const url = `/mesa/${TABLE_ID}/anfitriao`;

function hostTable(over: Partial<TableView> = {}): TableView {
  return tableView({
    role: 'host',
    you: 'p1',
    llm: { enabled: false, description: null, notice: null, secrets: false },
    state: hostState(),
    ...over,
  });
}

/** O painel abre por cima da mesa (a rota antiga leva à mesa e pede o painel): `root` é o painel. */
async function open(
  table: TableView = hostTable(),
  role: 'host' | 'player' = 'host',
  rules: RulesView = rulesView(),
) {
  const app = await setup(url);
  app.session.save(TABLE_ID, { token: 'tk', playerId: 'p1', role, title: 'x', savedAt: 1 });
  app.http.expectOne(`/tables/${TABLE_ID}`).flush(table);
  app.http.expectOne(`/tables/${TABLE_ID}/rules`).flush(rules);
  app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(hostCampaign);
  await app.settle();
  const live = () =>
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
  live();
  await app.settle();
  const root = (): HTMLElement => document.querySelector('dv-host-aside') as HTMLElement;
  const text = () => root()?.textContent ?? '';
  const type = async (selector: string, value: string): Promise<void> => {
    const input = root().querySelector(selector) as HTMLTextAreaElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await app.settle();
  };
  const submit = async (): Promise<void> => {
    (root().querySelector('form') as HTMLFormElement).dispatchEvent(
      new Event('submit', { cancelable: true }),
    );
    await app.settle();
  };
  const click = async (selector: string): Promise<void> => {
    (root().querySelector(selector) as HTMLElement).click();
    await app.settle();
  };
  return { ...app, page: app.root, root, text, live, type, submit, click };
}

/** Clica no botão primário da folha de confirmação aberta. */
async function confirm(settle: () => Promise<void>, label: string): Promise<void> {
  sheetButton(label)?.click();
  await settle();
}

/** O botão de uma folha aberta, pelo texto. */
function sheetButton(label: string): HTMLButtonElement | undefined {
  const dialog = allByRole(document.body, 'dialog')[0];
  return dialog
    ? (allByRole(dialog, 'button').find((b) => b.textContent?.includes(label)) as
        HTMLButtonElement | undefined)
    : undefined;
}

const bookTabs = (root: HTMLElement) =>
  allByRole(byRole(root, 'group', 'Partes do Livro') as HTMLElement, 'button');
const bookFilter = (root: HTMLElement, name: string) => byRole(root, 'button', name);
const drawerTabs = (root: HTMLElement) =>
  allByRole(byRole(root, 'group', 'Partes do painel') as HTMLElement, 'button');

describe('Painel do anfitrião (flutua sobre a mesa)', () => {
  it('abre como painel sobre a mesa, com as seções e a partida no topo', async () => {
    const { root, page, router } = await open();
    expect(router.url).toBe(`/mesa/${TABLE_ID}`); // a rota antiga leva à própria mesa
    expect(page().querySelector('h1')?.textContent).toContain('A Sombra do Vale'); // a mesa continua por baixo
    const headings = Array.from(root().querySelectorAll('h2')).map((h) => h.textContent?.trim());
    expect(headings).toEqual([
      'Painel do anfitrião',
      'Partida',
      'Ferramentas do turno', // sem mestre de IA o copiloto vai para depois das ferramentas do turno
      'Copiloto',
      'Marcos',
      'Fatos',
      'Livro',
    ]);
  });

  it('quem não é anfitrião volta para a mesa', async () => {
    const { router, settle } = await open(tableView({ role: 'player', you: 'p2' }), 'player');
    await settle();
    expect(router.url).toBe(`/mesa/${TABLE_ID}`);
    expect(document.querySelector('dv-host-aside')).toBeNull(); // jogador não tem painel
  });

  it('marcos mostram o status em texto e bloqueiam o botão que não vale com o motivo', async () => {
    const { root, text } = await open();
    expect(text()).toContain('ativo');
    expect(text()).toContain('pendente');
    expect(text()).toContain('Falta concluir: Chegada.');
    const buttons = Array.from(root().querySelectorAll<HTMLButtonElement>('dv-beats-panel button'));
    const blocked = buttons.filter((b) => b.getAttribute('aria-disabled') === 'true');
    expect(blocked.length).toBeGreaterThan(0);
    expect(blocked.every((b) => b.getAttribute('aria-describedby'))).toBe(true);
  });

  it('Concluir manda o comando do marco ativo', async () => {
    const { root, http, settle } = await open();
    const conclude = Array.from(
      root().querySelectorAll<HTMLButtonElement>('dv-beats-panel button'),
    ).find(
      (b) => b.textContent?.trim() === 'Concluir' && b.getAttribute('aria-disabled') !== 'true',
    );
    conclude?.click();
    await settle();
    http.expectNone(`/tables/${TABLE_ID}/commands`); // concluir pede confirmação
    await confirm(settle, 'Concluir');
    const request = http.expectOne(`/tables/${TABLE_ID}/commands`);
    expect(request.request.body).toEqual({ line: 'marco concluir chegada', revision: 3 });
    request.flush({ revision: 4, events: [], text: 'ok', status: 'active', turn_ended: false });
  });

  it('o fato oculto tem o selo "Oculto" e o botão Revelar; o revelado diz o turno', async () => {
    const { root, text, http, settle } = await open();
    const facts = root().querySelector('dv-facts-panel') as HTMLElement;
    expect(facts.querySelectorAll('.item__text--secret').length).toBe(1);
    expect(facts.textContent).toContain('Oculto');
    expect(text()).toContain('Revelado no turno 3');
    const reveal = Array.from(facts.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Revelar',
    );
    reveal?.click();
    await settle();
    http.expectNone(`/tables/${TABLE_ID}/commands`); // revelar não tem volta: pede confirmação
    await confirm(settle, 'Revelar');
    expect(http.expectOne(`/tables/${TABLE_ID}/commands`).request.body.line).toBe('revelar poco');
  });

  it('notas privadas, descrições e nomes aparecem como texto, nunca como marcação', async () => {
    const campaign = {
      ...hostCampaign,
      npcs: hostCampaign.npcs.map((n, i) =>
        i === 0
          ? { ...n, name: '<img src=x onerror=alert(1)>', private_notes: ['<b>negrito</b>'] }
          : n,
      ),
    };
    const app = await setup(url);
    app.session.save(TABLE_ID, {
      token: 'tk',
      playerId: 'p1',
      role: 'host',
      title: 'x',
      savedAt: 1,
    });
    app.http.expectOne(`/tables/${TABLE_ID}`).flush(hostTable());
    app.http.expectOne(`/tables/${TABLE_ID}/rules`).flush(rulesView());
    app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaign);
    await app.settle();
    const root = document.querySelector('dv-host-aside') as HTMLElement;
    expect(root.querySelector('dv-book-panel img')).toBeNull();
    expect(root.querySelector('dv-book-panel b')).toBeNull();
    expect(root.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(root.textContent).toContain('<b>negrito</b>');
  });

  it('NPC caído tem o selo e o hp em texto alternativo', async () => {
    const { root } = await open();
    const book = root().querySelector('dv-book-panel') as HTMLElement;
    expect(book.textContent).toContain('Caído');
    expect(book.querySelector('dv-pips')?.getAttribute('aria-label')).toBe(
      'pontos de vida: 6 de 8',
    );
  });

  describe('Livro', () => {
    const part = async (
      app: Awaited<ReturnType<typeof open>>,
      label: string,
    ): Promise<HTMLElement> => {
      bookTabs(app.root())
        .find((b) => b.textContent?.includes(label))
        ?.click();
      await app.settle();
      return app.root().querySelector('dv-book-panel') as HTMLElement;
    };
    const search = async (app: Awaited<ReturnType<typeof open>>, value: string): Promise<void> => {
      await app.type('dv-book-panel input[type="search"]', value);
    };

    it('abre nos NPCs, com a contagem de cada parte', async () => {
      const app = await open();
      const tabs = bookTabs(app.root()).map((t) => t.textContent?.replace(/\s+/g, ' ').trim());
      expect(tabs).toEqual(['NPCs (2)', 'Locais (2)', 'Facções (0)', 'Crônica (0)']);
      const names = Array.from(app.root().querySelectorAll('dv-book-panel .item__name')).map((n) =>
        n.textContent?.trim(),
      );
      expect(names).toEqual(['Bram', 'Vael']);
    });

    it('"Abrir em tela cheia" leva à página do Livro e fecha o painel', async () => {
      const app = await open();
      const link = byRole(app.root(), 'link', 'Abrir o Livro em tela cheia') as HTMLAnchorElement;
      expect(link.getAttribute('href')).toBe(`/mesa/${TABLE_ID}/livro`);
      link.click();
      await app.settle();
      expect(document.querySelector('dv-host-aside')).toBeNull();
    });

    it('os locais marcam onde o grupo está', async () => {
      const app = await open();
      const locais = await part(app, 'Locais');
      expect(locais.textContent).toContain('O grupo está aqui');
      expect(locais.textContent).toContain('Notas privadas de Vila');
    });

    it('a busca acha o NPC pelo nome e diz quando nada corresponde', async () => {
      const app = await open();
      await search(app, 'bra');
      const names = () =>
        Array.from(app.root().querySelectorAll('dv-book-panel .item__name')).map((n) =>
          n.textContent?.trim(),
        );
      expect(names()).toEqual(['Bram']);
      await search(app, 'zzz');
      expect(names()).toEqual([]);
      expect(app.text()).toContain('Nenhum NPC corresponde à busca.');
    });

    it('o filtro de caídos deixa só quem está caído e o botão diz que está ligado', async () => {
      const app = await open();
      bookFilter(app.root(), 'Só os caídos')?.click();
      await app.settle();
      const names = Array.from(app.root().querySelectorAll('dv-book-panel .item__name')).map((n) =>
        n.textContent?.trim(),
      );
      expect(names).toEqual(['Vael']);
      expect(bookFilter(app.root(), 'Só os caídos')?.getAttribute('aria-pressed')).toBe('true');
    });

    it('sem NPC caído o filtro diz isso, e não fala em busca', async () => {
      const state = hostState();
      for (const npc of Object.values(state.npcs)) {
        npc.alive = true;
      }
      const app = await open(hostTable({ state }));
      bookFilter(app.root(), 'Só os caídos')?.click();
      await app.settle();
      expect(app.text()).toContain('Nenhum NPC caído. Desligue o filtro');
      expect(app.text()).not.toContain('corresponde à busca');
    });

    describe('filtro de hostis', () => {
      const filters = (app: { root: () => HTMLElement }) =>
        allByRole(
          byRole(app.root(), 'group', 'Partes do Livro')?.parentElement as HTMLElement,
          'button',
        )
          .filter(
            (b) => b.getAttribute('aria-pressed') !== null && !bookTabs(app.root()).includes(b),
          )
          .map((b) => b.textContent?.trim());
      const names = (app: { root: () => HTMLElement }) =>
        Array.from(app.root().querySelectorAll('dv-book-panel .item__name')).map((n) =>
          n.textContent?.trim(),
        );
      /** Vael de pé e com disposição abaixo do limiar (-2): é o único hostil. */
      const withHostile = () => {
        const state = hostState();
        Object.assign(state.npcs, { monge: { ...state.npcs['monge'], alive: true, hp: 5 } });
        return hostTable({ state });
      };
      const rules = (hostile_below: number | null): RulesView => ({
        ...rulesView(),
        hostile_below,
      });

      it('fica ao lado de "Só os caídos" e deixa só quem está hostil', async () => {
        const app = await open(withHostile(), 'host', rules(-2));
        expect(filters(app)).toEqual(['Só os caídos', 'Hostis']);
        bookFilter(app.root(), 'Hostis')?.click();
        await app.settle();
        expect(names(app)).toEqual(['Vael']);
        expect(bookFilter(app.root(), 'Hostis')?.getAttribute('aria-pressed')).toBe('true');
      });

      it('segue a regra do motor: caído com disposição baixa não é hostil', async () => {
        const app = await open(hostTable(), 'host', rules(-2)); // o monge está caído
        bookFilter(app.root(), 'Hostis')?.click();
        await app.settle();
        expect(names(app)).toEqual([]);
        expect(app.text()).toContain('Nenhum NPC hostil. Desligue o filtro');
        expect(app.text()).not.toContain('corresponde à busca');
      });

      it('sem o limiar do sistema o Livro não oferece o filtro', async () => {
        const app = await open(withHostile(), 'host', rules(null));
        expect(filters(app)).toEqual(['Só os caídos']);
      });
    });

    it('anuncia quantos resultados a busca deixou', async () => {
      const app = await open();
      const status = () => app.root().querySelector('dv-book-panel [role="status"]')?.textContent;
      expect(status()).toContain('2 NPCs');
      await search(app, 'bra');
      expect(status()).toContain('1 NPC');
      expect(status()).not.toContain('NPCs');
    });

    it('sem facções na campanha a parte diz isso em uma linha', async () => {
      const app = await open();
      const faccoes = await part(app, 'Facções');
      expect(faccoes.textContent).toContain('Esta campanha não tem facções.');
    });
  });

  it('sem mestre de IA o copiloto diz em uma linha que está indisponível', async () => {
    const { root } = await open();
    const panel = root().querySelector('dv-copilot-panel') as HTMLElement;
    expect(panel.textContent).toContain('Indisponível');
    expect(panel.textContent).toContain('mestre de IA');
    expect(panel.querySelector('textarea')).toBeNull();
    expect(panel.querySelector('dv-state')).toBeNull(); // não ocupa a barra com um bloco de aviso
  });

  it('sem mestre de IA as ferramentas do turno vêm antes do copiloto; com ele, depois', async () => {
    const { root } = await open();
    const part = root().querySelector('.drawer__part') as HTMLElement;
    expect(Array.from(part.children).map((c) => c.tagName.toLowerCase())).toEqual([
      'dv-turn-tools',
      'dv-copilot-panel',
    ]);
  });

  it('encerrar a partida fica à parte, sob um filete, e continua pedindo confirmação', async () => {
    const { root } = await open();
    const end = byRole(root(), 'button', 'Encerrar a partida') as HTMLElement;
    expect(end.classList.contains('dv-button--danger')).toBe(true);
    const others = allByRole(
      root().querySelector('dv-lifecycle-tools') as HTMLElement,
      'button',
    ).filter((b) => b !== end);
    expect(others).toHaveLength(1); // só Pausar na outra linha
  });

  it('o copiloto manda a pergunta e mostra a resposta como texto, só na página', async () => {
    const llm = { enabled: true, description: 'x', notice: null, secrets: false };
    const { root, http, settle, type, submit } = await open(hostTable({ llm }));
    const panel = root().querySelector('dv-copilot-panel') as HTMLElement;
    expect(panel.textContent).toContain('A resposta só você lê');
    await type('dv-copilot-panel textarea', 'Qual o próximo marco?');
    await submit();
    const request = http.expectOne(`/tables/${TABLE_ID}/copilot`);
    expect(request.request.body).toEqual({ text: 'Qual o próximo marco?' });
    expect(panel.textContent).toContain('O copiloto está pensando');
    request.flush({ text: 'Ative <img src=x onerror=alert(1)> o altar.\nDepois fale com Bram.' });
    await settle();
    expect(panel.querySelector('img')).toBeNull();
    expect(panel.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(panel.textContent).toContain('Sobre: Qual o próximo marco?');
    expect(panel.querySelector('textarea')?.value).toBe('');
    expect(JSON.stringify(localStorage)).not.toContain('altar');
  });

  it('pergunta vazia pede o texto e recusa do servidor vira frase com saída', async () => {
    const llm = { enabled: true, description: 'x', notice: null, secrets: false };
    const { root, http, settle, type, submit } = await open(hostTable({ llm }));
    await submit();
    expect(root().querySelector('dv-copilot-panel')?.textContent).toContain('Escreva a pergunta.');
    http.expectNone(`/tables/${TABLE_ID}/copilot`);
    await type('dv-copilot-panel textarea', 'oi');
    await submit();
    http
      .expectOne(`/tables/${TABLE_ID}/copilot`)
      .flush(
        { error: { code: 'copilot_rate_limited', message: 'x' } },
        { status: 429, statusText: 'x' },
      );
    await settle();
    expect(root().querySelector('dv-copilot-panel [role="alert"]')?.textContent).toContain(
      'precisa de um instante',
    );
  });

  it('Fim do turno pede confirmação antes de mandar o comando', async () => {
    const { root, http, settle } = await open();
    const end = Array.from(root().querySelectorAll<HTMLButtonElement>('dv-turn-tools button')).find(
      (b) => b.textContent?.trim() === 'Fim do turno',
    );
    end?.click();
    await settle();
    http.expectNone(`/tables/${TABLE_ID}/commands`);
    expect(document.body.textContent).toContain('Encerra o turno 4 para todos');
    sheetButton('Encerrar o turno')?.click();
    await settle();
    expect(http.expectOne(`/tables/${TABLE_ID}/commands`).request.body.line).toBe('fim');
  });

  it('fechar o painel não perde a resposta do copiloto: reabrir mostra a mesma', async () => {
    const llm = { enabled: true, description: 'x', notice: null, secrets: false };
    const { root, page, http, type, submit, settle, text } = await open(hostTable({ llm }));
    await type('dv-copilot-panel textarea', 'E agora?');
    await submit();
    http.expectOne(`/tables/${TABLE_ID}/copilot`).flush({ text: 'Revele o poço.' });
    await settle();
    expect(text()).toContain('Revele o poço.');
    root().querySelector<HTMLButtonElement>('button[aria-label="Fechar o painel"]')?.click();
    await settle();
    expect(document.querySelector('dv-host-aside')).toBeNull();
    // Fechada, a mesa avisa que há resposta nova (texto, não só cor) e o leitor de tela é avisado.
    const toggle = byRole(page(), 'button', /Anfitrião/) as HTMLButtonElement | null;
    expect(toggle?.textContent).toContain('resposta nova');
    expect(page().querySelector('[role="status"].dv-visually-hidden')?.textContent).toContain(
      'A resposta do copiloto chegou.',
    );
    toggle?.click();
    await settle();
    http.expectNone(`/tables/${TABLE_ID}`); // a mesma mesa: nada recarrega
    expect(text()).toContain('Revele o poço.');
  });

  it('no celular as partes do painel se escolhem (Agora, Trama, Livro); uma de cada vez', async () => {
    const { root, settle } = await open();
    const off = () =>
      Array.from(root().querySelectorAll('.drawer__part')).map((el) =>
        el.classList.contains('drawer__part--off'),
      ); // a parte escondida é estado visual, sem papel
    expect(off()).toEqual([false, true, true]); // abre em "Agora"
    const tabs = drawerTabs(root());
    expect(tabs.map((t) => t.textContent?.trim())).toEqual(['Agora', 'Trama', 'Livro']);
    expect(tabs[0]?.getAttribute('aria-pressed')).toBe('true');
    tabs[1]?.click();
    await settle();
    expect(off()).toEqual([true, false, true]);
    expect(drawerTabs(root())[1]?.getAttribute('aria-pressed')).toBe('true');
  });

  it('cada botão repetido tem nome próprio (o marco ou o fato a que se refere)', async () => {
    const { root } = await open();
    const names = Array.from(
      root().querySelectorAll('dv-beats-panel button, dv-facts-panel button'),
    ).map((b) => b.getAttribute('aria-label'));
    expect(names).toContain('Ativar O altar'); // pendente: só Ativar
    expect(names).toContain('Concluir Chegada'); // ativo: Concluir e Falhar
    expect(names).toContain('Falhar Chegada');
    expect(names).not.toContain('Ativar Chegada'); // o que não serve no estado não aparece
    expect(names.some((n) => n?.startsWith('Revelar: A chave está no poco'))).toBe(true);
    expect(new Set(names).size).toBe(names.length);
  });

  it('o botão bloqueado aponta para o motivo escrito', async () => {
    const { root } = await open();
    const activate = root().querySelector<HTMLButtonElement>(
      'dv-beats-panel button[aria-label="Ativar O altar"]',
    );
    expect(activate?.getAttribute('aria-disabled')).toBe('true');
    const reason = root().querySelector('#' + activate?.getAttribute('aria-describedby'));
    expect(reason?.textContent).toContain('Falta concluir: Chegada.');
    const available = root().querySelector<HTMLButtonElement>(
      'dv-beats-panel button[aria-label="Concluir Chegada"]',
    );
    expect(available?.getAttribute('aria-disabled')).toBeNull();
  });

  it('Ferir abre a folha, escolhe o alvo e manda a linha', async () => {
    const { root, http, settle } = await open();
    const hurt = Array.from(
      root().querySelectorAll<HTMLButtonElement>('dv-turn-tools button'),
    ).find((b) => b.textContent?.trim() === 'Ferir');
    hurt?.click();
    await settle();
    const form = document.querySelector('dv-amount-sheet form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(http.expectOne(`/tables/${TABLE_ID}/commands`).request.body.line).toBe('ferir bia 1');
  });

  it('Ajustar recurso abre a folha e manda a linha de mudar', async () => {
    const resources = [
      { id: 'MANA', name: 'Mana', description: '', min: 0, max: 10, visible_to: 'all' as const },
    ];
    const { root, http, settle } = await open(hostTable(), 'host', { ...rulesView(), resources });
    const adjust = Array.from(
      root().querySelectorAll<HTMLButtonElement>('dv-turn-tools button'),
    ).find((b) => b.textContent?.trim() === 'Ajustar recurso');
    adjust?.click();
    await settle();
    const form = document.querySelector('dv-resource-sheet form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(http.expectOne(`/tables/${TABLE_ID}/commands`).request.body.line).toBe(
      'mudar bia MANA +1',
    );
  });

  it('sem recursos no sistema, Ajustar recurso fica bloqueado e diz por quê', async () => {
    const { root } = await open();
    const adjust = Array.from(
      root().querySelectorAll<HTMLButtonElement>('dv-turn-tools button'),
    ).find((b) => b.textContent?.trim() === 'Ajustar recurso');
    expect(adjust?.getAttribute('aria-disabled')).toBe('true');
    const reason = root().querySelector('#' + adjust?.getAttribute('aria-describedby'));
    expect(reason?.textContent).toContain('não declara recursos');
  });

  it('Descansar bloqueado diz por que o grupo não pode descansar', async () => {
    const { root } = await open(hostTable({ rest_block: 'todos já estão com o hp máximo' }));
    const rest = Array.from(
      root().querySelectorAll<HTMLButtonElement>('dv-turn-tools button'),
    ).find((b) => b.textContent?.trim() === 'Descansar');
    expect(rest?.getAttribute('aria-disabled')).toBe('true');
    const reason = root().querySelector('#' + rest?.getAttribute('aria-describedby'));
    expect(reason?.textContent?.trim()).toBe('Todos já estão com o hp máximo.');
  });

  it('Descansar livre quando o servidor não aponta bloqueio', async () => {
    const { root } = await open(hostTable({ rest_block: '' }));
    const rest = Array.from(
      root().querySelectorAll<HTMLButtonElement>('dv-turn-tools button'),
    ).find((b) => b.textContent?.trim() === 'Descansar');
    expect(rest?.getAttribute('aria-disabled')).toBeNull();
    expect(root().querySelector('#turn-rest-reason')).toBeNull();
  });

  it('a pergunta ao copiloto em várias linhas vai como uma linha só (o servidor recusa quebra)', async () => {
    const llm = { enabled: true, description: 'x', notice: null, secrets: false };
    const { root, http, type, submit } = await open(hostTable({ llm }));
    await type('dv-copilot-panel textarea', 'Bram disse:\n\n  "a chave"\nE agora?');
    await submit();
    expect(http.expectOne(`/tables/${TABLE_ID}/copilot`).request.body).toEqual({
      text: 'Bram disse: "a chave" E agora?',
    });
    expect(root().querySelector('dv-copilot-panel')).not.toBeNull();
  });

  it('se a mesa não carrega, a rota antiga cai na mesa e nenhuma folha abre', async () => {
    const app = await setup(url);
    app.session.save(TABLE_ID, {
      token: 'tk',
      playerId: 'p1',
      role: 'host',
      title: 'x',
      savedAt: 1,
    });
    app.http
      .expectOne(`/tables/${TABLE_ID}`)
      .flush({ error: { code: 'x', message: 'x' } }, { status: 500, statusText: 'x' });
    app.http.expectOne(`/tables/${TABLE_ID}/rules`).flush(rulesView());
    app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(hostCampaign);
    await app.settle();
    expect(app.router.url).toBe(`/mesa/${TABLE_ID}`);
    expect(document.querySelector('dv-host-aside')).toBeNull();
  });

  /** Abre a mesa como anfitrião, com o painel fechado e o botão dele à mão. */
  async function openTable() {
    const app = await setup(`/mesa/${TABLE_ID}`);
    app.session.save(TABLE_ID, {
      token: 'tk',
      playerId: 'p1',
      role: 'host',
      title: 'x',
      savedAt: 1,
    });
    app.http.expectOne(`/tables/${TABLE_ID}`).flush(hostTable());
    app.http.expectOne(`/tables/${TABLE_ID}/rules`).flush(rulesView());
    app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(hostCampaign);
    await app.settle();
    const toggle = () => byRole(app.root(), 'button', /Anfitrião/) as HTMLButtonElement | null;
    const panel = () => app.root().querySelector('dv-host-aside');
    return { app, toggle, panel };
  }

  it('o painel flutua sobre a mesa, leva o foco e o devolve ao fechar', async () => {
    const { app, toggle, panel } = await openTable();
    expect(panel()).toBeNull(); // fechado por padrão
    toggle()?.click();
    await app.settle();
    expect(panel()).not.toBeNull(); // a classe de entrada sai sozinha: o jsdom não tem animação
    expect(toggle()?.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('.cdk-overlay-backdrop')).toBeNull(); // sem fundo: a cena segue à vista
    expect(byRole(app.root(), 'heading', 'Painel do anfitrião')?.getAttribute('tabindex')).toBe(
      '-1',
    ); // recebe o foco ao abrir
    app
      .root()
      .querySelector<HTMLButtonElement>('dv-host-aside [aria-label="Fechar o painel"]')
      ?.click();
    await app.settle();
    expect(panel()).toBeNull(); // sem animação no jsdom, sai na hora
    expect(document.activeElement).toBe(toggle());
  });

  it('Esc com o foco dentro do painel o fecha', async () => {
    const { app, toggle, panel } = await openTable();
    toggle()?.click();
    await app.settle();
    (byRole(app.root(), 'heading', 'Painel do anfitrião') as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await app.settle();
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(toggle());
  });

  it('com o painel aberto o resultado de uma ação aparece nele, e a barra de ações não o repete', async () => {
    const { app, toggle, panel } = await openTable();
    toggle()?.click();
    await app.settle();
    const store = app.harness.fixture.debugElement
      .query(By.css('dv-table-page'))
      .injector.get(TableStore);
    store.reply.set('O mestre respondeu.');
    await app.settle();
    expect(panel()?.querySelector('dv-notice')?.textContent).toContain('O mestre respondeu.');
    expect(app.root().querySelector('dv-action-dock dv-notice')).toBeNull();
    toggle()?.click();
    await app.settle();
    expect(app.root().querySelector('dv-action-dock dv-notice')?.textContent).toContain(
      'O mestre respondeu.',
    );
  });

  it('Esc fecha o painel de onde estiver o foco, mas não quando uma folha está aberta nem se outro já tratou a tecla', async () => {
    const { app, toggle, panel } = await openTable();
    toggle()?.click();
    await app.settle();
    const press = (target: EventTarget, prevent = false) => {
      const event = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      if (prevent) {
        event.preventDefault();
      }
      target.dispatchEvent(event);
    };
    const sheet = document.createElement('div');
    sheet.className = 'dv-sheet';
    document.body.append(sheet);
    press(document.body);
    await app.settle();
    expect(panel()).not.toBeNull(); // há uma folha aberta: o Esc é dela
    sheet.remove();
    press(document.body, true);
    await app.settle();
    expect(panel()).not.toBeNull(); // já tratado por quem veio antes
    press(document.body); // o foco está fora do painel (no corpo da página)
    await app.settle();
    expect(panel()).toBeNull();
  });

  it('fechar o painel não apaga a pergunta que estava sendo escrita ao copiloto', async () => {
    const llm = { enabled: true, description: 'x', notice: null, secrets: false };
    const app = await setup(`/mesa/${TABLE_ID}`);
    app.session.save(TABLE_ID, {
      token: 'tk',
      playerId: 'p1',
      role: 'host',
      title: 'x',
      savedAt: 1,
    });
    app.http.expectOne(`/tables/${TABLE_ID}`).flush(hostTable({ llm }));
    app.http.expectOne(`/tables/${TABLE_ID}/rules`).flush(rulesView());
    app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(hostCampaign);
    await app.settle();
    const toggle = () => byRole(app.root(), 'button', /Anfitrião/) as HTMLButtonElement | null;
    toggle()?.click();
    await app.settle();
    const field = () =>
      app.root().querySelector('dv-copilot-panel textarea') as HTMLTextAreaElement;
    field().value = 'Quem é o ferreiro?';
    field().dispatchEvent(new Event('input'));
    await app.settle();
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await app.settle();
    expect(document.querySelector('dv-host-aside')).toBeNull();
    toggle()?.click();
    await app.settle();
    expect(field().value).toBe('Quem é o ferreiro?'); // a pergunta continua lá
  });

  it('o botão do painel só liga o painel ao botão quando ele existe', async () => {
    const { app, toggle } = await openTable();
    expect(toggle()?.hasAttribute('aria-controls')).toBe(false);
    toggle()?.click();
    await app.settle();
    expect(toggle()?.getAttribute('aria-controls')).toBe('painel-anfitriao');
    expect(app.root().querySelector('#painel-anfitriao')).not.toBeNull();
  });

  describe('em tela estreita, onde o painel cobre quase tudo', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('o que fica atrás dele não recebe foco nem é lido (inert), e volta ao fechar', async () => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width') }));
      const { app, toggle } = await openTable();
      const box = () => app.root().querySelector('.table-box') as HTMLElement;
      expect(box().hasAttribute('inert')).toBe(false); // fechado: a mesa é toda de quem joga
      toggle()?.click();
      await app.settle();
      expect(box().hasAttribute('inert')).toBe(true);
      expect(app.root().querySelector('dv-chat-dock')?.hasAttribute('inert')).toBe(true);
      expect(app.root().querySelector('dv-host-aside')?.hasAttribute('inert')).toBe(false);
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      await app.settle();
      expect(box().hasAttribute('inert')).toBe(false);
    });

    it('em tela larga a cena segue ativa por trás do painel', async () => {
      vi.stubGlobal('matchMedia', () => ({ matches: false }));
      const { app, toggle } = await openTable();
      toggle()?.click();
      await app.settle();
      expect(app.root().querySelector('.table-box')?.hasAttribute('inert')).toBe(false);
    });
  });
});
