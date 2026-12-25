import type { Campaign, EventView, EventsView, TableView } from '@contract/api_responses';
import { TABLE_ID, campaignView, rulesView, tableView } from '../../../../testing/fixtures';
import { byRole } from '../../../../testing/query';
import { setup } from '../../../../testing/setup';
import { semanticProblems } from '../../../../testing/semantics';

const url = `/mesa/${TABLE_ID}`;
const event = (index: number, turn: number, over: Partial<EventView> = {}): EventView => ({
  index,
  turn,
  kind: 'move',
  text: `mecânica ${index}`,
  prose: `prosa ${index}`,
  narration: null,
  outcome: null,
  d20: null,
  d6: null,
  fallen: null,
  ...over,
});
const eventsView = (
  revision: number,
  events: EventView[] = [],
  talk: EventsView['talk'] = [],
  talkSeq = 0,
): EventsView => ({
  revision,
  events,
  talk,
  talk_seq: talkSeq,
  chat: [],
  chat_seq: 0,
  speaking: null,
  draft: null,
  draft_seq: 0,
});

function withCharacter(over: Partial<TableView> = {}): TableView {
  const table = tableView({
    players: [
      { id: 'p1', name: 'Ana', role: 'host', character_ids: [] },
      { id: 'p2', name: 'Bia', role: 'player', character_ids: ['bia'] },
    ],
    ...over,
  });
  table.state = {
    ...table.state,
    turn: 2,
    characters: {
      bia: {
        id: 'bia',
        name: 'Bia',
        attributes: {},
        hp: 8,
        max_hp: 10,
        resources: {},
        inventory: [],
        sheet: {},
      },
      zed: {
        id: 'zed',
        name: 'Zed',
        attributes: {},
        hp: 0,
        max_hp: 10,
        resources: {},
        inventory: [],
        sheet: {},
      },
    },
  };
  return table;
}

async function open(
  table: TableView = withCharacter(),
  campaign: Campaign | ReturnType<typeof campaignView> = campaignView(),
  rules: ReturnType<typeof rulesView> = rulesView(),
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
  app.http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaign);
  await app.settle();
  const events = (wait: string) =>
    app.http.expectOne(
      (r) => r.url === `/tables/${TABLE_ID}/events` && r.params.get('wait') === wait,
    );
  return { ...app, events };
}

describe('Mesa: situação, novidades e acessibilidade', () => {
  it('a tela tem estrutura semântica: main, um h1, títulos em ordem e nome em tudo que se opera', async () => {
    const { root, events, settle } = await open();
    events('0').flush(eventsView(3));
    await settle();
    expect(semanticProblems(root())).toEqual([]);
  });

  it('diz de quem é a vez (quem está caído não segura o turno)', async () => {
    const { root, events, settle } = await open(withCharacter({ acted: { bia: 2 } }));
    events('0').flush(eventsView(3));
    await settle();
    const turn = byRole(root(), 'status', /^Turno 2/) as HTMLElement;
    expect(turn.textContent).toContain('Turno 2');
    expect(turn.textContent).toContain('Você já agiu'); // Zed está fora de combate
    expect(turn.textContent).not.toContain('falta');
  });

  it('o anfitrião tem "Convidar" no cabeçalho; o jogador comum não', async () => {
    const player = await open();
    player.events('0').flush(eventsView(3));
    await player.settle();
    expect(byRole(player.root(), 'link', /Convidar/)).toBeNull();
  });

  it('a ordem do HTML é a de leitura: situação e cena, a história, a minha ficha, as ações', async () => {
    const { root, events, settle } = await open();
    events('0').flush(eventsView(3));
    await settle();
    const at = (selector: string): Element => root().querySelector(selector) as Element;
    const regions = [
      at('[role="status"]'), // a situação do turno
      at('[aria-label="Cena"]'),
      at('[aria-label="A história"]'),
      at('[aria-label="Minha ficha"]'),
      at('[aria-label="Ações"]'),
    ];
    regions.slice(1).forEach((region, i) => {
      const before = regions[i] as Element;
      expect(
        before.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });
    expect(at('[aria-label="Minha ficha"]').textContent).toContain('Bia'); // a ficha existe no HTML (a CSS a mostra só em 90rem)
  });

  it('o log só anuncia depois da carga inicial', async () => {
    const { root, events, settle } = await open();
    events('0').flush(eventsView(3, [event(1, 1)]));
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await settle();
    expect(root().querySelector('[role="log"]')?.getAttribute('aria-live')).toBe('polite');
  });

  it('mostra a todos quem está falando com o mestre, em nota discreta no fim da história, e a tira quando acaba', async () => {
    const { root, events, settle } = await open();
    events('0').flush({ ...eventsView(3), speaking: 'p1' });
    await settle();
    const line = root().querySelector('.table__feed > .dv-note') as HTMLElement;
    expect(line.textContent).toContain('Ana está falando com o mestre…');
    expect(line.getAttribute('aria-hidden')).toBe('true'); // quem usa leitor ouve a região viva, uma vez só
    const live = [...root().querySelectorAll('[role="status"]')].map((e) => e.textContent);
    expect(live.some((text) => text?.includes('Ana está falando com o mestre…'))).toBe(true);
    const next = events('20');
    expect(next.request.params.get('since_speaking')).toBe('p1'); // a próxima espera já diz o que a tela sabe
    next.flush({ ...eventsView(3), speaking: null, draft: null, draft_seq: 0 });
    await settle();
    expect(root().querySelector('.table__feed > .dv-note')).toBeNull();
  });

  it('quem escreveu o texto lê a própria espera, e não o próprio nome como se fosse de outro', async () => {
    const { root, events, settle } = await open();
    events('0').flush({ ...eventsView(3), speaking: 'p2' });
    await settle();
    const text = (root().querySelector('.table__feed > .dv-note') as HTMLElement).textContent;
    expect(text).toContain('O mestre está lendo o que você escreveu…');
    expect(text).not.toContain('Bia');
  });

  it('sem ninguém falando com o mestre, não há linha', async () => {
    const { root, events, settle } = await open();
    events('0').flush(eventsView(3));
    await settle();
    expect(root().querySelector('.table__feed > .dv-note')).toBeNull();
  });

  it('a ficha do painel nasce aberta, o rótulo diz o que abre e o recolher sobrevive a um novo render', async () => {
    const { root, events, http, settle } = await open();
    events('0').flush(eventsView(3));
    await settle();
    const details = () => root().querySelector('.table__mine details') as HTMLDetailsElement;
    expect(details().open).toBe(true);
    expect(details().querySelector('summary')?.textContent).toContain('Ficha de Bia');
    details().open = false; // a pessoa recolhe
    details().dispatchEvent(new Event('toggle'));
    await settle();
    events('20').flush(eventsView(4, [event(2, 1)])); // chega algo e a página renderiza de novo
    await settle();
    http.expectOne(`/tables/${TABLE_ID}`).flush(withCharacter({ revision: 4 }));
    http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView());
    await settle();
    expect(details().open).toBe(false); // continua recolhida
  });

  it('a descrição da cena fica sempre à vista, sem "Ver a cena" nem accordion', async () => {
    const campaign = {
      locations: [
        {
          id: 'vila',
          name: 'Vila de Pedra',
          description: 'Casas de pedra agarradas à encosta.',
          connections: [],
          private_notes: [],
        },
      ],
      npcs: [],
    } as unknown as Campaign;
    const { root, events, settle } = await open(withCharacter(), campaign);
    events('0').flush(eventsView(3));
    await settle();
    const scene = root().querySelector('[aria-label="Cena"]') as HTMLElement;
    expect(scene.textContent).toContain('Casas de pedra agarradas à encosta.');
    expect(scene.querySelector('details')).toBeNull();
    expect(scene.textContent).not.toContain('Ver a cena');
  });

  it('depois de ir por uma saída (a cena muda), o foco volta ao botão Ir, não ao body', async () => {
    const campaign = {
      locations: [
        { id: 'vila', name: 'Vila', description: '', connections: ['floresta'], private_notes: [] },
        { id: 'floresta', name: 'Floresta', description: '', connections: [], private_notes: [] },
      ],
      npcs: [],
    } as unknown as Campaign;
    const { root, events, http, settle, reveal } = await open(withCharacter(), campaign);
    events('0').flush(eventsView(3));
    await settle();
    const exit = Array.from(root().querySelectorAll('dv-action-dock button')).find(
      (b) => b.textContent?.trim() === 'Ir',
    ) as HTMLButtonElement;
    exit.focus();
    exit.click();
    await settle();
    const confirm = document.querySelector(
      '.dv-sheet__foot .dv-button--primary',
    ) as HTMLButtonElement;
    confirm.click();
    await settle();
    http.expectOne(`/tables/${TABLE_ID}/commands`).flush({
      revision: 4,
      events: [],
      text: '',
      status: 'active',
      turn_ended: false,
    });
    await settle();
    const moved = withCharacter({ revision: 4 });
    moved.state = { ...moved.state, current_location_id: 'floresta' };
    http.expectOne(`/tables/${TABLE_ID}`).flush(moved);
    http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaign);
    await settle();
    await settle();
    events('20').flush(eventsView(4));
    await settle();
    await reveal();
    expect(document.activeElement).toBe(exit); // o botão Ir continua na barra: o foco não se perde
  });

  it('abrir a mesa não rouba o foco para a história', async () => {
    const { root, events, settle } = await open();
    (document.activeElement as HTMLElement | null)?.blur();
    events('0').flush(eventsView(3));
    await settle();
    expect(document.activeElement).not.toBe(root().querySelector('[aria-label="A história"]'));
  });

  it('um evento novo na mesma cena não move o foco', async () => {
    const { root, events, http, settle } = await open();
    events('0').flush(eventsView(3));
    await settle();
    (document.activeElement as HTMLElement | null)?.blur(); // o foco está no body
    events('20').flush(eventsView(4, [event(2, 1)]));
    await settle();
    http.expectOne(`/tables/${TABLE_ID}`).flush(withCharacter({ revision: 4 })); // a mesa é relida: cena nova (objeto novo), mesmo nome
    http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView());
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(document.activeElement).not.toBe(root().querySelector('[aria-label="A história"]'));
  });

  it('a cena não lista saídas: ir é pelo botão Ir da barra', async () => {
    const { root, events, settle } = await open();
    events('0').flush(eventsView(3));
    await settle();
    expect(root().querySelector('dv-scene-card')?.textContent).not.toContain('Saídas');
    expect(root().querySelector('dv-scene-card button')).toBeNull();
  });

  it('o turno do feed é um cabeçalho de capítulo com ornamento', async () => {
    const { root, events, settle } = await open();
    events('0').flush(eventsView(3, [event(1, 1)]));
    await settle();
    const turn = byRole(root(), 'heading', /Turno 1/) as HTMLElement;
    expect(turn.querySelector('dv-ornament')).not.toBeNull();
    expect(turn.textContent).toContain('Turno 1');
  });

  it('sem conexão, as ações ficam bloqueadas com o motivo', async () => {
    const { root, events, settle } = await open();
    events('0').flush(
      { error: { code: 'x', message: 'falhou' } } as never,
      { status: 500, statusText: 'x' } as never,
    );
    await settle();
    expect(root().querySelector('#dock-reason')?.textContent).toContain('Sem conexão com a mesa');
    const ir = Array.from(root().querySelectorAll('dv-action-dock button')).find(
      (b) => b.textContent?.trim() === 'Ir',
    );
    expect(ir?.getAttribute('aria-disabled')).toBe('true');
  });
});

describe('Mesa', () => {
  it('sair da página no meio da carga não deixa um laço ao vivo órfão', async () => {
    const app = await setup(url);
    app.session.save(TABLE_ID, {
      token: 'tk',
      playerId: 'p2',
      role: 'player',
      title: 'x',
      savedAt: 1,
    });
    const pending = [
      app.http.expectOne(`/tables/${TABLE_ID}`),
      app.http.expectOne(`/tables/${TABLE_ID}/rules`),
      app.http.expectOne(`/tables/${TABLE_ID}/campaign`),
    ];
    app.harness.fixture.destroy();
    pending[0]?.flush(withCharacter());
    pending[1]?.flush(rulesView());
    pending[2]?.flush(campaignView());
    await app.settle();
    app.http.expectNone((r) => r.url === `/tables/${TABLE_ID}/events`);
  });

  it('mostra a cena, o grupo e o título', async () => {
    const { root, events, settle } = await open();
    events('0').flush(eventsView(3));
    await settle();
    expect(root().textContent).toContain('A Sombra do Vale');
    expect(root().textContent).toContain('Turno 2');
    expect(root().querySelector('dv-scene-card')?.textContent).toContain('Vila');
    expect(root().querySelector('dv-scene-card')?.textContent).toContain('ferreiro');
    const party = root().querySelector('dv-party-strip') as HTMLElement;
    expect(party.textContent).toContain('Bia');
    expect(party.querySelector('dv-badge')?.textContent?.trim()).toBe('você');
    expect(party.textContent).toContain('fora de combate'); // Zed está com hp 0
    expect(party.querySelector('dv-pips')?.getAttribute('aria-label')).toBe(
      'pontos de vida: 8 de 10',
    );
  });

  it('a primeira chamada ao vivo carrega a janela inicial sem esperar, as seguintes esperam 20 s', async () => {
    const { events, settle } = await open(withCharacter({ revision: 120 }));
    const first = events('0');
    expect(first.request.params.get('since')).toBe('70');
    expect(first.request.headers.get('Authorization')).toBe('Bearer tk');
    first.flush(eventsView(120));
    await settle();
    expect(events('20').request.params.get('since')).toBe('120');
  });

  it('o feed mostra a narração, a nota mecânica sempre à vista (sem accordion) e a fala do mestre', async () => {
    const { root, events, settle } = await open();
    events('0').flush(
      eventsView(
        3,
        [event(1, 1), event(2, 2, { narration: 'O vento muda de direção.', kind: 'damage' })],
        [{ seq: 1000, after: 2, to: 'bia', text: 'Cuidado com o altar.' }],
        1000,
      ),
    );
    await settle();
    const text = root().querySelector('dv-feed-list')?.textContent ?? '';
    expect(text).toContain('prosa 1');
    expect(text).toContain('O vento muda de direção.');
    expect(text).not.toContain('prosa 2'); // a narração do LLM substitui a prosa do evento
    expect(text).toContain('mecânica 2');
    expect(root().querySelectorAll('.feed__note').length).toBe(2); // uma nota por evento, direto no texto
    expect(root().querySelector('dv-feed-list details')).toBeNull();
    expect(text).not.toContain('Como foi resolvido');
    expect(text).toContain('Mestre');
    expect(text).toContain('Cuidado com o altar.');
    expect(root().querySelectorAll('.feed__turn').length).toBe(2);
  });

  it('o selo de desfecho aparece com ícone e texto, uma vez, só onde há desfecho', async () => {
    const { root, events, settle } = await open();
    events('0').flush(
      eventsView(3, [
        event(1, 1, { kind: 'check', outcome: 'failure', text: 'Bia testa Lutar: total 3' }),
        event(2, 1),
      ]),
    );
    await settle();
    const seals = root().querySelectorAll('.feed__seal');
    expect(seals.length).toBe(1);
    expect(seals[0]?.textContent?.trim()).toBe('Falha');
    expect(root().querySelector('.feed__narration')?.className).not.toMatch(/danger|ok/);
    expect(seals[0]?.querySelector('dv-icon')).not.toBeNull();
    expect(root().querySelector('.feed__note')?.textContent).toContain('total 3');
  });

  it('o botão do painel do anfitrião só aparece para o anfitrião', async () => {
    const host = await open(withCharacter({ role: 'host' }));
    host.events('0').flush(eventsView(3));
    await host.settle();
    const toggle = byRole(host.root(), 'button', /Anfitrião/);
    expect(toggle?.textContent).toContain('Anfitrião');
    expect(toggle?.getAttribute('aria-expanded')).toBe('false'); // fechado por padrão: o conteúdo é privado
    expect(host.root().querySelector('dv-host-aside')).toBeNull();
  });

  it('o jogador não vê o botão do painel do anfitrião', async () => {
    const { root, events, settle } = await open();
    events('0').flush(eventsView(3));
    await settle();
    expect(byRole(root(), 'button', /Anfitrião/)).toBeNull();
  });

  it('a nota de como foi resolvido sai em palavras de quem joga, sem códigos nem símbolos', async () => {
    const { root, events, settle } = await open();
    events('0').flush(
      eventsView(3, [
        event(1, 1, { text: 'Bia testa Lutar: 2d6 [3, 4] → total 9, hp 8 (FOR 2, AGI 1).' }),
      ]),
    );
    await settle();
    const note = root().querySelector('.feed__note')?.textContent ?? '';
    expect(note).toContain('Força 2');
    expect(note).toContain('Agilidade 1');
    expect(note).toContain('2d6: 3 e 4');
    expect(note).toContain('vida 8');
    expect(note).not.toMatch(/\bFOR\b|\bAGI\b|\bhp\b|\[|→/); // nada técnico na nota
  });

  it('os turnos passados desbotam e o atual fica nítido', async () => {
    const { root, events, settle } = await open();
    events('0').flush(eventsView(3, [event(0, 0), event(1, 2)]));
    await settle();
    const [old, current] = Array.from(root().querySelectorAll<HTMLElement>('.feed__event'));
    expect(old?.style.getPropertyValue('--fade')).toBe('0.57');
    expect(current?.style.getPropertyValue('--fade')).toBe('0');
  });

  it('só o que chegou depois do carregamento anima a tinta nova', async () => {
    const { root, events, settle, reveal } = await open();
    events('0').flush(eventsView(3, [event(1, 1)]));
    await settle();
    expect(root().querySelectorAll('.feed__event--new').length).toBe(0); // a carga inicial entra sem animar
    events('20').flush(eventsView(4, [event(2, 1)]));
    await settle();
    expect(root().querySelectorAll('.feed__event--new').length).toBe(0); // ainda espera a vez
    await reveal();
    expect(root().querySelectorAll('.feed__event--new').length).toBe(1);
    expect(root().querySelector('.feed__event--new')?.textContent).toContain('prosa 2');
  });

  describe('a rolagem de dado na fila da história', () => {
    const roll = (index: number): EventView =>
      event(index, 1, { kind: 'check', d20: 7, text: `teste ${index}` });

    it('a cena vem na vez da rolagem, e o resultado por escrito só depois que o dado pousa', async () => {
      const { root, events, settle, reveal } = await open();
      events('0').flush(eventsView(3, [event(1, 1)]));
      await settle();
      events('20').flush(eventsView(4, [roll(2)]));
      await settle();
      expect(root().querySelector('dv-dice-overlay')).toBeNull();
      await reveal(1); // a vez da rolagem: a mão lança
      expect(root().querySelector('dv-dice-overlay')).not.toBeNull();
      expect(root().textContent).not.toContain('prosa 2');
      await reveal(0.9); // o dado pousou
      expect(root().textContent).toContain('prosa 2');
      expect(root().querySelector('dv-dice-overlay')).not.toBeNull();
    });

    it('com a animação desligada pelo autor, não há cena e o texto entra na vez de sempre', async () => {
      const { root, events, settle, reveal } = await open(withCharacter(), campaignView(), {
        ...rulesView(),
        dice_animation: false,
      });
      events('0').flush(eventsView(3, [event(1, 1)]));
      await settle();
      events('20').flush(eventsView(4, [roll(2)]));
      await settle();
      await reveal(1);
      expect(root().querySelector('dv-dice-overlay')).toBeNull();
      expect(root().textContent).toContain('prosa 2');
    });

    it('com movimento reduzido, não há cena e o texto entra na vez de sempre', async () => {
      const { root, events, settle, reveal, clock } = await open();
      clock.dice = 0;
      events('0').flush(eventsView(3, [event(1, 1)]));
      await settle();
      events('20').flush(eventsView(4, [roll(2)]));
      await settle();
      await reveal(1);
      expect(root().querySelector('dv-dice-overlay')).toBeNull();
      expect(root().textContent).toContain('prosa 2');
    });

    it('a rolagem do histórico, da carga inicial, não encena', async () => {
      const { root, events, settle } = await open();
      events('0').flush(eventsView(3, [roll(1)]));
      await settle();
      expect(root().querySelector('dv-dice-overlay')).toBeNull();
      expect(root().textContent).toContain('prosa 1');
    });
  });

  describe('a vela de quem caiu', () => {
    const fall = (index: number, id = 'zed'): EventView =>
      event(index, 1, {
        kind: 'damage',
        outcome: 'incapacitated',
        fallen: { kind: 'character', id, skull: false },
      });
    const names = (root: () => HTMLElement) =>
      root().querySelector('dv-fall-scene')?.textContent?.replace(/\s+/g, ' ').trim();

    it('a vela vem depois do texto do evento, com o nome de quem caiu', async () => {
      const { root, events, settle, reveal } = await open();
      events('0').flush(eventsView(3, [event(1, 1)]));
      await settle();
      events('20').flush(eventsView(4, [fall(2)]));
      await settle();
      expect(root().querySelector('dv-fall-scene')).toBeNull();
      expect(root().textContent).not.toContain('prosa 2');
      await reveal(1); // a vez do texto: ele aparece e a vela com ele
      expect(root().textContent).toContain('prosa 2');
      expect(names(root)).toBe('Zed caiu, ainda dá para salvar');
    });

    it('a queda do histórico, da carga inicial, não encena', async () => {
      const { root, events, settle } = await open();
      events('0').flush(eventsView(3, [fall(1)]));
      await settle();
      expect(root().querySelector('dv-fall-scene')).toBeNull();
    });

    it('dano que não derruba e NPC caído sem a marca não acendem nada', async () => {
      const { root, events, settle, reveal } = await open();
      events('0').flush(eventsView(3, [event(1, 1)]));
      await settle();
      events('20').flush(
        eventsView(4, [
          event(2, 1, { kind: 'damage', outcome: 'damage' }),
          event(3, 1, {
            kind: 'damage',
            outcome: 'incapacitated',
            fallen: { kind: 'npc', id: 'ferreiro', skull: false },
          }),
        ]),
      );
      await settle();
      await reveal(10);
      expect(root().textContent).toContain('prosa 3');
      expect(root().querySelector('dv-fall-scene')).toBeNull();
    });

    it('o NPC com a marca do autor cai com a caveira, com o nome dele', async () => {
      const { root, events, settle, reveal } = await open();
      events('0').flush(eventsView(3, [event(1, 1)]));
      await settle();
      events('20').flush(
        eventsView(4, [
          event(2, 1, {
            kind: 'damage',
            outcome: 'incapacitated',
            fallen: { kind: 'npc', id: 'ferreiro', skull: true },
          }),
        ]),
      );
      await settle();
      expect(root().querySelector('dv-fall-scene')).toBeNull();
      await reveal(1);
      expect(root().querySelector('.fall--dead')).not.toBeNull();
      expect(names(root)).toBe('ferreiro caiu de vez');
    });

    it('a caveira não cede à vela que chega depois, mas a vela cede à caveira', async () => {
      const { root, events, settle, reveal } = await open();
      events('0').flush(eventsView(3, [event(1, 1)]));
      await settle();
      const skull = event(2, 1, {
        kind: 'damage',
        outcome: 'incapacitated',
        fallen: { kind: 'npc', id: 'ferreiro', skull: true },
      });
      events('20').flush(eventsView(4, [fall(3), skull, fall(4, 'bia')]));
      await settle();
      await reveal(10);
      expect(root().querySelector('.fall--dead')).not.toBeNull();
      expect(root().querySelector('.fall--down')).toBeNull();
    });

    describe('a derrota da mesa', () => {
      const lost = (revision: number) => ({
        ...withCharacter({ status: 'lost' }),
        revision,
      });
      const card = (root: () => HTMLElement) =>
        (root().querySelector('dv-outcome-card') as HTMLElement).textContent ?? '';

      it('uma caveira por personagem vem antes do cartão de desfecho', async () => {
        const { root, events, http, settle, reveal } = await open();
        events('0').flush(eventsView(3, [event(1, 1)]));
        await settle();
        events('20').flush(eventsView(4, [fall(2)]));
        await settle();
        http.expectOne(`/tables/${TABLE_ID}`).flush(lost(4));
        http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView());
        await settle();
        expect(card(root)).not.toContain('Derrota'); // o cartão espera a caveira
        await reveal(1); // o texto da queda aparece e a tela alcança a derrota
        expect(root().querySelectorAll('.fall--dead .fall__plaque')).toHaveLength(2);
        expect(names(root)).toContain('Bia');
        expect(names(root)).toContain('Zed');
        expect(card(root)).not.toContain('Derrota');
        await reveal(10); // a camada sai e o cartão entra
        expect(root().querySelector('dv-fall-scene')).toBeNull();
        expect(card(root)).toContain('Derrota');
      });

      it('um toque na caveira libera o cartão na hora', async () => {
        const { root, events, http, settle, reveal } = await open();
        events('0').flush(eventsView(3, [event(1, 1)]));
        await settle();
        events('20').flush(eventsView(4, [fall(2)]));
        await settle();
        http.expectOne(`/tables/${TABLE_ID}`).flush(lost(4));
        http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView());
        await settle();
        await reveal(1);
        root().querySelector<HTMLElement>('dv-scene-veil')?.click();
        await settle();
        expect(root().querySelector('dv-fall-scene')).toBeNull();
        expect(card(root)).toContain('Derrota');
      });

      it('abrir uma mesa que já está perdida não encena nem segura o cartão', async () => {
        const { root, events, settle } = await open(withCharacter({ status: 'lost' }));
        events('0').flush(eventsView(3));
        await settle();
        expect(root().querySelector('dv-fall-scene')).toBeNull();
        expect(card(root)).toContain('Derrota');
      });
    });

    it('dois que caem juntos dividem a mesma camada, cada um com o seu nome', async () => {
      const { root, events, settle, reveal } = await open();
      events('0').flush(eventsView(3, [event(1, 1)]));
      await settle();
      events('20').flush(eventsView(4, [fall(2, 'zed'), fall(3, 'bia')]));
      await settle();
      await reveal(10);
      expect(root().querySelectorAll('dv-fall-scene')).toHaveLength(1);
      expect(root().querySelectorAll('.fall__plaque')).toHaveLength(2);
      expect(names(root)).toContain('Zed caiu');
      expect(names(root)).toContain('Bia caiu');
    });

    it('a cena ocupa o palco no centro da janela, como o dado, e o próximo texto espera ela acabar', async () => {
      const { root, events, settle, reveal } = await open();
      events('0').flush(eventsView(3, [event(1, 1)]));
      await settle();
      events('20').flush(eventsView(4, [fall(2), event(3, 1)]));
      await settle();
      await reveal(1);
      const veil = root().querySelector('dv-scene-veil');
      expect(veil?.getAttribute('popover')).toBe('manual');
      expect(veil?.getAttribute('aria-hidden')).toBe('true');
      await reveal(2);
      expect(root().textContent).not.toContain('prosa 3');
      await reveal(2);
      expect(root().querySelector('dv-scene-veil')).toBeNull();
      expect(root().textContent).toContain('prosa 3');
    });

    it('pular a espera mostra o texto e a vela logo em seguida', async () => {
      const { root, events, settle } = await open();
      events('0').flush(eventsView(3, [event(1, 1)]));
      await settle();
      events('20').flush(eventsView(4, [fall(2)]));
      await settle();
      expect(root().querySelector('dv-fall-scene')).toBeNull();
      const skip = Array.from(root().querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Mostrar tudo'),
      );
      skip?.click();
      await settle();
      expect(root().textContent).toContain('prosa 2');
      expect(names(root)).toBe('Zed caiu, ainda dá para salvar');
    });

    it('um toque, Esc ou o tempo tiram a camada', async () => {
      const { root, events, settle, reveal } = await open();
      events('0').flush(eventsView(3, [event(1, 1)]));
      await settle();
      events('20').flush(eventsView(4, [fall(2)]));
      await settle();
      await reveal(1);
      expect(root().querySelector('dv-fall-scene')).not.toBeNull();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await settle();
      expect(root().querySelector('dv-fall-scene')).toBeNull();

      events('20').flush(eventsView(5, [fall(3, 'bia')]));
      await settle();
      await reveal(4); // a história ainda espera o tempo da cena dispensada
      expect(root().querySelector('dv-fall-scene')).not.toBeNull();
      root().querySelector<HTMLElement>('dv-scene-veil')?.click();
      await settle();
      expect(root().querySelector('dv-fall-scene')).toBeNull();

      events('20').flush(eventsView(6, [fall(4)]));
      await settle();
      await reveal(4);
      expect(root().querySelector('dv-fall-scene')).not.toBeNull();
      await reveal(10); // sem toque, sai sozinha
      expect(root().querySelector('dv-fall-scene')).toBeNull();
    });

    it('com movimento reduzido a vela aparece já apagada, na hora, sem encenar', async () => {
      const { root, events, settle, clock } = await open();
      clock.reduced = true;
      events('0').flush(eventsView(3, [event(1, 1)]));
      await settle();
      events('20').flush(eventsView(4, [fall(2)]));
      await settle();
      expect(root().textContent).toContain('prosa 2');
      expect(names(root)).toBe('Zed caiu, ainda dá para salvar');
      expect(root().querySelector('.fall--animated')).toBeNull();
    });
  });

  it('texto com HTML na narração e na fala aparece como texto', async () => {
    const { root, events, settle } = await open();
    events('0').flush(
      eventsView(
        3,
        [event(1, 2, { narration: '<img src=x onerror=alert(1)> oi', prose: '<b>x</b>' })],
        [{ seq: 1, after: 1, to: 'bia', text: '<script>alert(1)</script>' }],
        1,
      ),
    );
    await settle();
    expect(root().querySelector('dv-feed-list img')).toBeNull();
    expect(root().querySelector('dv-feed-list script')).toBeNull();
    expect(root().querySelector('dv-feed-list')?.textContent).toContain(
      '<img src=x onerror=alert(1)> oi',
    );
  });

  it('um evento novo chega pelo long-poll e a mesa é relida (hp, turno, quem agiu)', async () => {
    const { root, events, http, settle, reveal } = await open();
    events('0').flush(eventsView(3));
    await settle();
    events('20').flush(eventsView(4, [event(3, 2)]));
    await settle();
    expect(root().textContent).not.toContain('prosa 3'); // a narração espera a vez
    await reveal();
    expect(root().textContent).toContain('prosa 3');
    const reread = http.expectOne(`/tables/${TABLE_ID}`);
    http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView());
    const table = withCharacter({ revision: 4 });
    (table.state.characters['bia'] ?? { hp: 0 }).hp = 5;
    reread.flush(table);
    await settle();
    expect(root().querySelector('dv-party-strip dv-pips')?.getAttribute('aria-label')).toBe(
      'pontos de vida: 5 de 10',
    );
  });

  it('a vida do grupo só muda depois que a narração do golpe aparece', async () => {
    const { root, events, http, settle, reveal } = await open();
    events('0').flush(eventsView(3));
    await settle();
    events('20').flush(eventsView(4, [event(3, 2)]));
    await settle();
    const reread = http.expectOne(`/tables/${TABLE_ID}`);
    http.expectOne(`/tables/${TABLE_ID}/campaign`).flush(campaignView());
    const table = withCharacter({ revision: 4 });
    (table.state.characters['bia'] ?? { hp: 0 }).hp = 5;
    reread.flush(table);
    await settle();
    const pips = () => root().querySelector('dv-party-strip dv-pips')?.getAttribute('aria-label');
    expect(pips()).toBe('pontos de vida: 8 de 10'); // ainda esperando a vez do texto
    await reveal();
    expect(pips()).toBe('pontos de vida: 5 de 10');
  });

  it('um lote grande também entra em fila, um item de cada vez', async () => {
    const { root, events, settle, reveal } = await open();
    events('0').flush(eventsView(3));
    await settle();
    const lote = [3, 4, 5, 6, 7, 8, 9].map((index) => event(index, 2));
    events('20').flush(eventsView(10, lote));
    await settle();
    const shown = () => root().querySelectorAll('.feed__event').length;
    expect(shown()).toBe(0);
    await reveal(1);
    expect(shown()).toBe(1);
    await reveal(2);
    expect(shown()).toBe(3);
    await reveal(60);
    expect(shown()).toBe(7);
  });

  it('sem personagem avisa e leva a criar um', async () => {
    const { root, events, settle } = await open(tableView());
    events('0').flush(eventsView(3));
    await settle();
    const link = root().querySelector('dv-notice a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(`/mesa/${TABLE_ID}/personagem`);
  });

  it('mostra o aviso do LLM da mesa quando ele está ligado', async () => {
    const table = withCharacter({
      llm: {
        enabled: true,
        description: 'm',
        notice: 'O texto vai ao servidor de LLM.',
        secrets: false,
      },
    });
    const { root, events, settle } = await open(table);
    events('0').flush(eventsView(3));
    await settle();
    expect(root().querySelector('.table__llm')?.textContent).toContain(
      'O texto vai ao servidor de LLM.',
    );
  });

  it('o anfitrião vê o botão de convidar e a cena sai da campanha inteira', async () => {
    const campaign = {
      locations: [
        {
          id: 'vila',
          name: 'Vila de Pedra',
          description: 'Casas.',
          connections: ['floresta'],
          private_notes: [],
        },
        { id: 'floresta', name: 'Floresta', description: '', connections: [], private_notes: [] },
      ],
      npcs: [{ id: 'ferreiro', name: 'Bram' }],
    } as unknown as Campaign;
    const table = withCharacter({ role: 'host', you: 'p1' });
    (table.state as unknown as { npcs: unknown }).npcs = {
      ferreiro: {
        location_id: 'vila',
        alive: true,
        hp: 1,
        max_hp: 1,
        attributes: {},
        disposition: 0,
      },
    };
    const { root, events, settle } = await open(table, campaign);
    events('0').flush(eventsView(3));
    await settle();
    expect(root().querySelector('dv-scene-card')?.textContent).toContain('Vila de Pedra');
    expect(root().querySelector('dv-scene-card')?.textContent).toContain('Bram');
    expect(root().querySelector('a[href$="/convite"]')).not.toBeNull();
  });

  it('um jogador comum não vê o botão de convidar', async () => {
    const { root, events, settle } = await open();
    events('0').flush(eventsView(3));
    await settle();
    expect(root().querySelector('a[href$="/convite"]')).toBeNull();
  });

  it.each([
    ['won', 'Vitória'],
    ['lost', 'Derrota'],
  ] as const)(
    'partida terminada (%s) mostra o desfecho com o resumo e os próximos passos',
    async (status, word) => {
      const { root, events, settle } = await open(withCharacter({ status }));
      events('0').flush(eventsView(3));
      await settle();
      const card = root().querySelector('dv-outcome-card') as HTMLElement;
      expect(card.textContent).toContain(word);
      expect(card.textContent).toContain('Turnos');
      expect(card.textContent).toContain('Tempo de jogo');
      const back = card.querySelector('a[href="/c/sombra-do-vale/mesas"]');
      expect(back?.textContent).toContain('Voltar às mesas');
      expect(card.querySelector('a[href$="/livro"]')?.textContent).toContain('Ver o Livro');
      expect(card.textContent).not.toContain('Jogar de novo'); // só o anfitrião recria a mesa
    },
  );

  describe('o cartão de desfecho vem para a vista', () => {
    let scrolled: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      scrolled = vi.fn();
      Element.prototype.scrollIntoView =
        scrolled as unknown as typeof Element.prototype.scrollIntoView;
      vi.stubGlobal('matchMedia', () => ({ matches: false }));
    });

    afterEach(() => {
      vi.unstubAllGlobals();
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });

    /** Os elementos para onde a tela foi levada que são o cartão de desfecho. */
    const cardScrolls = () =>
      scrolled.mock.contexts.filter(
        (element) => (element as HTMLElement).closest('dv-outcome-card') !== null,
      );

    it('o feed rola para o fim da história, e o cartão (no alto) é trazido de volta', async () => {
      const { events, settle } = await open(withCharacter({ status: 'won' }));
      events('0').flush(eventsView(3));
      await settle();
      expect(cardScrolls()).toHaveLength(1);
    });

    it('com a partida em andamento nada leva a tela ao cartão', async () => {
      const { events, settle } = await open(withCharacter({}));
      events('0').flush(eventsView(3));
      await settle();
      expect(cardScrolls()).toHaveLength(0);
    });
  });

  it('o anfitrião vê Jogar de novo, que leva a criar uma mesa da mesma campanha', async () => {
    const { root, events, settle } = await open(withCharacter({ status: 'won', role: 'host' }));
    events('0').flush(eventsView(3));
    await settle();
    const again = root().querySelector('dv-outcome-card a[href="/c/sombra-do-vale/nova-mesa"]');
    expect(again?.textContent).toContain('Jogar de novo');
  });

  it('com a partida em andamento não há cartão de desfecho', async () => {
    const { root, events, settle } = await open(withCharacter({}));
    events('0').flush(eventsView(3));
    await settle();
    expect(root().querySelector('dv-outcome-card section')).toBeNull();
  });

  it('sem conexão mostra o estado em texto e volta ao vivo', async () => {
    const { root, events, settle } = await open();
    events('0').error(new ProgressEvent('error'));
    await settle();
    expect(root().querySelector('dv-connection-badge')?.textContent).toContain('Sem conexão');
  });

  it('sessão expirada (401) avisa, esquece a sessão e oferece voltar', async () => {
    const { root, events, session, settle } = await open();
    events('0').flush(
      { error: { code: 'unauthorized', message: 'token inválido' } },
      { status: 401, statusText: 'Unauthorized' },
    );
    await settle();
    await vi.waitFor(() => expect(session.get(TABLE_ID)).toBeNull());
    await settle();
    expect(root().textContent).toContain('Sua sessão nesta mesa não vale mais.');
    expect(root().querySelector('dv-notice a[href="/c/sombra-do-vale/mesas"]')).not.toBeNull();
  });

  it('mesa que sumiu (404) avisa', async () => {
    const { root, events, settle } = await open();
    events('0').flush(
      { error: { code: 'table_not_found', message: 'mesa não encontrada' } },
      { status: 404, statusText: 'x' },
    );
    await settle();
    expect(root().textContent).toContain('Esta mesa não existe mais neste servidor.');
  });

  it('mesa que sumiu ao abrir não oferece "Tentar de novo", só voltar; falha de rede oferece', async () => {
    const gone = await setup(url);
    gone.session.save(TABLE_ID, {
      token: 'tk',
      playerId: 'p2',
      role: 'player',
      title: 'x',
      savedAt: 1,
    });
    gone.http
      .expectOne(`/tables/${TABLE_ID}`)
      .flush(
        { error: { code: 'table_not_found', message: 'x' } },
        { status: 404, statusText: 'x' },
      );
    gone.http
      .match(() => true)
      .forEach((r) =>
        r.flush(
          { error: { code: 'table_not_found', message: 'x' } },
          { status: 404, statusText: 'x' },
        ),
      );
    await gone.settle();
    const buttons = Array.from(gone.root().querySelectorAll('button')).map((b) =>
      b.textContent?.trim(),
    );
    expect(buttons).not.toContain('Tentar de novo');
    expect(gone.root().textContent).toContain('Voltar ao início');
  });

  it('falha de rede ao abrir a mesa oferece "Tentar de novo"', async () => {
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

  it('falha ao abrir a mesa mostra o erro e esquece o token inválido', async () => {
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
  });

  it('sair da página cancela a espera em andamento', async () => {
    const { events, harness, settle } = await open();
    events('0').flush(eventsView(3));
    await settle();
    const waiting = events('20');
    await harness.navigateByUrl('/');
    await settle();
    expect(waiting.cancelled).toBe(true);
  });

  it('sem eventos mostra um convite a agir', async () => {
    const { root, events, settle } = await open();
    events('0').flush(eventsView(3));
    await settle();
    expect(root().textContent).toContain('Nada aconteceu ainda.');
  });
});
