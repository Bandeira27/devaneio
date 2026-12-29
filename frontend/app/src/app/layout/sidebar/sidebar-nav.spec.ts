import { buildSidebar, type SidebarInput, type SidebarModel } from './sidebar-nav';

const TABLE = 'a'.repeat(16);
const OTHER = 'b'.repeat(16);
const CAMPAIGNS = [
  { id: 'vale', title: 'A Sombra do Vale' },
  { id: 'mar', title: 'Mar de Cinzas' },
];

function build(over: Partial<SidebarInput> = {}): SidebarModel {
  return buildSidebar({
    url: '/',
    campaigns: CAMPAIGNS,
    editorAvailable: true,
    latestTable: null,
    tableRole: () => null,
    ...over,
  });
}

const labels = (items: { label: string }[]) => items.map((item) => item.label);
const campaign = (model: SidebarModel, id: string) => model.campaigns.find((c) => c.id === id);
const groupTitles = (model: SidebarModel, id: string) =>
  campaign(model, id)?.groups.map((group) => group.title);

describe('a barra lateral: o início', () => {
  it('sempre leva às campanhas', () => {
    const item = build().start.items[0];
    expect(item).toMatchObject({ label: 'Campanhas', link: ['/'], exact: true });
  });

  it('oferece continuar a mesa mais recente, só se houver', () => {
    expect(labels(build().start.items)).toEqual(['Campanhas', 'Rascunhos']);
    const model = build({ latestTable: { tableId: TABLE, title: 'Noite no Vale' } });
    expect(model.start.items[2]).toMatchObject({
      label: 'Continuar: Noite no Vale',
      link: ['/mesa', TABLE],
    });
  });
});

describe('a barra lateral: os rascunhos', () => {
  it('têm um item próprio para quem edita, com a quantidade se há algum', () => {
    const item = (over: Partial<SidebarInput>) => build(over).start.items[1];
    expect(item({ drafts: 2 })).toMatchObject({ label: 'Rascunhos (2)', link: ['/rascunhos'] });
    expect(item({ drafts: 0 })).toMatchObject({ label: 'Rascunhos', link: ['/rascunhos'] });
    expect(labels(build({ drafts: 2, editorAvailable: false }).start.items)).toEqual(['Campanhas']);
  });
});

describe('a barra lateral: a conta', () => {
  it('com a conta aberta, dentro de /conta o início vira o grupo Conta, com as seções', () => {
    const model = build({ url: '/conta/amigos', accountSignedIn: true });
    expect(model.start.title).toBe('Conta');
    expect(labels(model.start.items)).toEqual([
      'Voltar às campanhas',
      'Perfil',
      'Minhas mesas',
      'Amigos',
      'Convites',
      'Meus personagens',
    ]);
    expect(model.start.items[3]?.link).toEqual(['/conta', 'amigos']);
    expect(model.campaigns).toHaveLength(2); // a lista de campanhas continua embaixo
  });

  it('sem a conta aberta, /conta mostra o início de sempre', () => {
    expect(build({ url: '/conta', accountSignedIn: false }).start.title).toBe('Início');
  });

  it('fora de /conta o início não muda, mesmo com a conta aberta', () => {
    const model = build({ url: '/', accountSignedIn: true });
    expect(model.start.title).toBe('Início');
    expect(labels(model.start.items)).toEqual(['Campanhas', 'Rascunhos']);
  });
});

describe('a barra lateral: continuar dentro da mesa', () => {
  it('não repete o atalho da mesa que já está aberta', () => {
    const latestTable = { tableId: TABLE, title: 'Noite no Vale' };
    expect(labels(build({ url: `/mesa/${TABLE}`, latestTable }).start.items)).toEqual([
      'Campanhas',
      'Rascunhos',
    ]);
    expect(labels(build({ url: `/mesa/${OTHER}`, latestTable }).start.items)).toEqual([
      'Campanhas',
      'Rascunhos',
      'Continuar: Noite no Vale',
    ]);
  });
});

describe('a barra lateral: as campanhas', () => {
  it('lista uma entrada por campanha, levando à visão geral', () => {
    const model = build();
    expect(model.campaigns.map((c) => [c.id, c.title, c.link])).toEqual([
      ['vale', 'A Sombra do Vale', ['/c', 'vale']],
      ['mar', 'Mar de Cinzas', ['/c', 'mar']],
    ]);
  });

  it('só a campanha ativa expande, e as outras ficam recolhidas', () => {
    const model = build({ url: '/c/mar/mesas' });
    expect(campaign(model, 'mar')?.active).toBe(true);
    expect(campaign(model, 'vale')?.active).toBe(false);
    expect(campaign(model, 'vale')?.groups).toEqual([]);
    expect(campaign(model, 'mar')?.groups.length).toBeGreaterThan(0);
  });

  it('nenhuma expande fora de uma campanha', () => {
    for (const url of ['/', '/configuracao', `/mesa/${TABLE}`, `/entrar/${TABLE}/abc`]) {
      expect(build({ url }).campaigns.every((c) => !c.active && c.groups.length === 0)).toBe(true);
    }
  });

  it('a ativa mostra a visão geral, as mesas e o editor, com os destinos absolutos', () => {
    const model = build({ url: '/c/vale' });
    expect(groupTitles(model, 'vale')).toEqual(['Campanha']);
    const [play] = campaign(model, 'vale')?.groups ?? [];
    expect(play?.items.map((item) => [item.label, item.link, item.exact])).toEqual([
      ['Visão geral', ['/c', 'vale'], true],
      ['Mesas', ['/c', 'vale', 'mesas'], false],
      ['Editor', ['/c', 'vale', 'roteiro'], false],
    ]);
  });

  it('criar a mesa deixa a campanha dona expandida', () => {
    const model = build({ url: '/c/vale/nova-mesa' });
    expect(campaign(model, 'vale')?.active).toBe(true);
  });

  it('uma campanha que o catálogo não conhece não expande nada', () => {
    const model = build({ url: '/c/sumiu/mesas' });
    expect(model.campaigns.every((c) => !c.active)).toBe(true);
  });

  it('ids de itens são únicos', () => {
    const model = build({
      url: `/mesa/${TABLE}`,
      latestTable: { tableId: TABLE, title: 'x' },
      tableRole: () => 'host',
    });
    const ids = [
      ...model.start.items,
      ...model.campaigns.flatMap((c) => c.groups.flatMap((g) => g.items)),
      ...(model.table?.items ?? []),
      ...(model.footer?.items ?? []),
    ].map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('a barra lateral: quem só joga', () => {
  const player = (over: Partial<SidebarInput> = {}) => build({ editorAvailable: false, ...over });

  it('não vê o roteiro, a campanha nova nem a configuração', () => {
    const model = player({ url: '/c/vale' });
    expect(groupTitles(model, 'vale')).toEqual(['Campanha']);
    expect(model.create).toBeNull();
    expect(model.footer).toBeNull();
  });

  it('ainda vê as campanhas, a visão geral e as mesas', () => {
    const model = player({ url: '/c/vale' });
    expect(labels(campaign(model, 'vale')?.groups[0]?.items ?? [])).toEqual([
      'Visão geral',
      'Mesas',
    ]);
    expect(model.campaigns).toHaveLength(2);
  });
});

describe('a barra lateral: quem escreve (o editor atende este navegador)', () => {
  it('oferece a campanha nova e a configuração', () => {
    const model = build();
    expect(model.create).toMatchObject({
      id: 'nova',
      title: 'Nova campanha',
      link: ['/c', 'nova', 'roteiro'],
      active: false,
      groups: [],
    });
    expect(model.footer?.items.map((item) => [item.label, item.link])).toEqual([
      ['Configuração', ['/configuracao']],
    ]);
  });

  it('na campanha nova a entrada é o próprio editor: não há partes a abrir', () => {
    const model = build({ url: '/c/nova/roteiro/locais' });
    expect(model.create?.active).toBe(true);
    expect(model.create?.link).toEqual(['/c', 'nova', 'roteiro']);
    expect(model.create?.groups).toEqual([]);
    expect(model.campaigns.every((c) => !c.active)).toBe(true);
  });
});

describe('a barra lateral: a mesa atual', () => {
  const inTable = (role: 'host' | 'player' | null, url = `/mesa/${TABLE}`) =>
    build({ url, tableRole: (id) => (id === TABLE ? role : null) });

  it('só existe dentro de uma mesa', () => {
    expect(build({ url: '/' }).table).toBeNull();
    expect(build({ url: '/c/vale' }).table).toBeNull();
    expect(build({ url: `/entrar/${TABLE}` }).table).toBeNull();
    expect(inTable('host').table?.title).toBe('Mesa atual');
  });

  it('vale também na ficha e no convite, sem confundir com um id inválido', () => {
    expect(inTable('host', `/mesa/${TABLE}/personagem`).table).not.toBeNull();
    expect(inTable('host', `/mesa/${TABLE}/convite?x=1`).table).not.toBeNull();
    expect(build({ url: '/mesa/curto' }).table).toBeNull();
    expect(build({ url: `/mesa/${TABLE}x` }).table).toBeNull();
  });

  it('o anfitrião vê a mesa, o Livro, a ficha e o convite', () => {
    const items = inTable('host').table?.items ?? [];
    expect(items.map((item) => [item.label, item.link])).toEqual([
      ['Mesa', ['/mesa', TABLE]],
      ['Livro', ['/mesa', TABLE, 'livro']],
      ['Seu personagem', ['/mesa', TABLE, 'ficha']],
      ['Convidar', ['/mesa', TABLE, 'convite']],
    ]);
    expect(items[0]?.exact).toBe(true);
  });

  it('o jogador não vê o convite, e quem a sessão não conhece também não', () => {
    expect(labels(inTable('player').table?.items ?? [])).toEqual([
      'Mesa',
      'Livro',
      'Seu personagem',
    ]);
    expect(labels(inTable(null).table?.items ?? [])).toEqual(['Mesa', 'Livro', 'Seu personagem']);
  });

  it('o papel é o da mesa aberta, não o de outra', () => {
    const model = build({
      url: `/mesa/${OTHER}`,
      tableRole: (id) => (id === TABLE ? 'host' : 'player'),
    });
    expect(labels(model.table?.items ?? [])).toEqual(['Mesa', 'Livro', 'Seu personagem']);
  });
});
