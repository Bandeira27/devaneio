import { found } from '../../testing/found';
import { setup } from '../../testing/setup';

const ANA = { id: 'u1', handle: 'ana', display_name: 'Ana' };
const TABLE = 'a1b2c3d4e5f60718';
const SESSIONS = [
  {
    id: 's1',
    label: 'Firefox no Linux',
    created_at: 1,
    last_seen_at: Date.now() / 1000,
    current: true,
  },
  { id: 's2', label: 'Chrome no Android', created_at: 1, last_seen_at: 1, current: false },
];

type App = Awaited<ReturnType<typeof setup>>;

function failure(code: string, status: number) {
  return [{ error: { code, message: 'm' } }, { status, statusText: 'erro' }] as const;
}

const NO_FRIENDS = { friends: [], incoming: [], outgoing: [] };
const CAIO = { id: 'u2', handle: 'caio', display_name: 'Caio' };
const DORA = { id: 'u3', handle: 'dora', display_name: 'Dora' };

/** Responde às leituras que a tela faz ao conhecer a conta: aparelhos, mesas e amigos. */
function flushLists(
  app: App,
  tables: unknown[] = [],
  friends: object = NO_FRIENDS,
  invites: unknown[] = [],
  characters: unknown[] = [],
): void {
  app.http.expectOne('/accounts/me/sessions').flush(SESSIONS);
  app.http.expectOne('/accounts/me/tables').flush(tables);
  // Cada seção da conta lê só a sua lista: a que não está na tela não faz o pedido.
  const bySection: [string, object][] = [
    ['/accounts/me/friends', friends],
    ['/accounts/me/invites', invites],
    ['/accounts/me/characters', characters],
  ];
  for (const [url, body] of bySection) {
    for (const request of app.http.match(url)) {
      request.flush(body);
    }
  }
}

/** Abre `/conta` (ou `/conta/<seção>`, com a conta aberta) e responde a `GET /accounts/me`. */
async function open(
  me: 'signed' | 'anonymous' | 'insecure' | 'unavailable' | 'failed',
  section = 'perfil',
): Promise<App> {
  const app = await setup(me === 'signed' ? `/conta/${section}` : '/conta');
  const request = app.http.expectOne('/accounts/me');
  if (me === 'signed') {
    request.flush(ANA);
    await app.settle();
    flushLists(app);
  } else if (me === 'anonymous') {
    request.flush(...failure('unauthorized', 401));
  } else if (me === 'insecure') {
    request.flush(...failure('https_required', 403));
  } else if (me === 'failed') {
    request.flush(...failure('internal', 500));
  } else {
    request.flush(...failure('not_found', 404));
  }
  await app.settle();
  return app;
}

function field(app: App, label: string): HTMLInputElement {
  const found = Array.from(app.root().querySelectorAll('dv-field')).find((f) =>
    f.textContent?.includes(label),
  );
  const input = found?.querySelector('input');
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`campo não achado: ${label}`);
  }
  return input;
}

function type(app: App, label: string, value: string): void {
  const input = field(app, label);
  input.value = value;
  input.dispatchEvent(new Event('input'));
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

/** Confirma a folha de confirmação aberta, pelo texto do botão. */
async function confirmSheet(app: App, label: string): Promise<void> {
  await app.settle();
  const found = Array.from(
    document.querySelectorAll<HTMLButtonElement>('.dv-sheet__foot button'),
  ).find((b) => b.textContent?.includes(label));
  if (found === undefined) {
    throw new Error(`botão da folha não achado: ${label}`);
  }
  found.click();
  await app.settle();
}

function submitFormWith(app: App, heading: string): void {
  const form = Array.from(app.root().querySelectorAll('form')).find((f) =>
    f.textContent?.includes(heading),
  );
  form?.dispatchEvent(new Event('submit', { cancelable: true }));
}

describe('Conta: estados', () => {
  it('em conexão insegura avisa e não oferece formulário', async () => {
    const app = await open('insecure');
    expect(app.root().textContent).toContain('não é seguro');
    expect(app.root().querySelector('form')).toBeNull();
  });

  it('num servidor sem contas diz isso e deixa tentar de novo', async () => {
    const app = await open('unavailable');
    expect(app.root().textContent).toContain('não tem contas');
    expect(app.root().querySelector('form')).toBeNull();
    expect(app.root().querySelector('dv-state button')).toBeNull(); // tentar de novo não adianta
  });

  it('quando o servidor não responde, deixa tentar de novo', async () => {
    const app = await open('failed');
    button(app, 'Tentar de novo').click();
    await app.settle();
    app.http.expectOne('/accounts/me').flush(ANA);
    await app.settle();
    flushLists(app);
    await app.settle();
    expect(app.root().textContent).toContain('Conectado');
  });

  it('sem sessão mostra só o login, com criar conta e recuperar como texto de saída, sem abas', async () => {
    const app = await open('anonymous');
    expect(app.root().querySelector('h1')?.textContent).toContain('Entrar');
    expect(app.root().querySelector('[role="group"][aria-label]')).toBeNull();
    expect(app.root().querySelector('[aria-pressed]')).toBeNull();
    expect(app.root().textContent).toContain('Ainda não tem conta?');
    expect(button(app, 'Criar conta')).toBeTruthy();
    expect(button(app, 'Esqueci a senha')).toBeTruthy();
  });

  it('criar conta e entrar são a mesma tela, com o texto de volta', async () => {
    const app = await open('anonymous');
    button(app, 'Criar conta').click();
    await app.settle();
    expect(app.root().querySelector('h1')?.textContent).toContain('Criar conta');
    expect(app.root().textContent).toContain('Já tem conta?');
    button(app, 'Entrar').click();
    await app.settle();
    expect(app.root().querySelector('h1')?.textContent).toContain('Entrar');
  });

  it('com a conta aberta, /conta vai ao perfil', async () => {
    const app = await open('signed');
    expect(app.router.url).toBe('/conta/perfil');
    expect(app.root().querySelector('h1')?.textContent).toContain('Perfil');
  });
});

describe('Conta: entrar e criar', () => {
  it('valida antes de enviar e leva o erro ao campo', async () => {
    const app = await open('anonymous');
    submitFormWith(app, 'Entrar');
    await app.settle();
    expect(app.root().textContent).toContain('letras minúsculas');
    app.http.expectNone('/accounts/login');
  });

  it('entra com usuário e senha e mostra os aparelhos', async () => {
    const app = await open('anonymous');
    type(app, 'Usuário', ' Ana ');
    type(app, 'Senha', 'uma senha longa');
    submitFormWith(app, 'Entrar');
    await app.settle();
    const login = app.http.expectOne('/accounts/login');
    expect(login.request.body).toEqual({ handle: 'ana', password: 'uma senha longa' });
    login.flush({ account: ANA, recovery_code: null });
    await app.settle();
    flushLists(app);
    await app.settle();
    expect(app.root().textContent).toContain('Conectado');
    expect(app.root().textContent).toContain('Firefox no Linux');
    expect(app.root().textContent).toContain('este aparelho');
    expect(field(app, 'Senha atual').value).toBe('');
  });

  it('senha errada mostra a frase humana e fica na tela', async () => {
    const app = await open('anonymous');
    type(app, 'Usuário', 'ana');
    type(app, 'Senha', 'errada errada');
    submitFormWith(app, 'Entrar');
    await app.settle();
    app.http.expectOne('/accounts/login').flush(...failure('invalid_credentials', 401));
    await app.settle();
    expect(app.root().textContent).toContain('Usuário ou senha incorretos');
  });

  it('criar conta de fora do computador mostra o campo do código assim que abre e o manda', async () => {
    const app = await open('anonymous');
    button(app, 'Criar conta').click();
    await app.settle();
    app.http.expectOne('/accounts/signup-policy').flush({ requires_invite: true });
    await app.settle();
    type(app, 'Usuário', 'ana');
    type(app, 'Nome para mostrar', 'Ana');
    type(app, 'Senha', 'uma senha longa');
    type(app, 'Código do convite', 'AAAA-BBBB-CCCC-DDDD');
    submitFormWith(app, 'Criar conta');
    await app.settle();
    const signup = app.http.expectOne('/accounts');
    expect(signup.request.body).toEqual({
      handle: 'ana',
      display_name: 'Ana',
      password: 'uma senha longa',
      signup_code: 'AAAA-BBBB-CCCC-DDDD',
    });
    signup.flush({ account: ANA, recovery_code: 'AAAA-BBBB-CCCC-DDDD' });
    await app.settle();
    flushLists(app);
    await app.settle();
    expect(app.root().textContent).toContain('Guarde o seu código de recuperação');
    const copy = app.root().querySelector('dv-copy-field input') as HTMLInputElement;
    expect(copy.value).toBe('AAAA-BBBB-CCCC-DDDD');
    button(app, 'Já guardei').click();
    await app.settle();
    expect(app.root().textContent).not.toContain('Guarde o seu código');
  });

  it('criar conta no computador do servidor não mostra o campo do código', async () => {
    const app = await open('anonymous');
    button(app, 'Criar conta').click();
    await app.settle();
    app.http.expectOne('/accounts/signup-policy').flush({ requires_invite: false });
    await app.settle();
    expect(app.root().textContent).not.toContain('Código do convite');
  });

  it('se o servidor não responde a política, a recusa do cadastro ainda mostra o campo do código', async () => {
    const app = await open('anonymous');
    button(app, 'Criar conta').click();
    await app.settle();
    app.http.expectOne('/accounts/signup-policy').flush(...failure('internal', 500));
    await app.settle();
    expect(app.root().textContent).not.toContain('Código do convite');
    type(app, 'Usuário', 'ana');
    type(app, 'Nome para mostrar', 'Ana');
    type(app, 'Senha', 'uma senha longa');
    submitFormWith(app, 'Criar conta');
    await app.settle();
    app.http.expectOne('/accounts').flush(...failure('invite_required', 403));
    await app.settle();
    expect(app.root().textContent).toContain('digite o código de convite de cadastro');
    expect(app.root().textContent).toContain('Código do convite');
  });

  it('recuperar manda usuário, código e senha nova', async () => {
    const app = await open('anonymous');
    button(app, 'Esqueci a senha').click();
    await app.settle();
    type(app, 'Usuário', 'ana');
    type(app, 'Código de recuperação', 'AAAA-BBBB-CCCC-DDDD');
    type(app, 'Senha nova', 'nova senha longa');
    submitFormWith(app, 'Definir senha e entrar');
    await app.settle();
    const recover = app.http.expectOne('/accounts/recover');
    expect(recover.request.body).toEqual({
      handle: 'ana',
      code: 'AAAA-BBBB-CCCC-DDDD',
      password: 'nova senha longa',
    });
    recover.flush({ account: ANA, recovery_code: 'NOVO-NOVO-NOVO-NOVO' });
    await app.settle();
    app.http.expectOne('/accounts/me/sessions').flush(SESSIONS);
    await app.settle();
    expect(app.root().textContent).toContain('Guarde o seu código de recuperação');
  });
});

describe('Conta: quem está logado', () => {
  it('desconecta o aparelho de outro e recarrega a lista', async () => {
    const app = await open('signed');
    button(app, 'Desconectar').click();
    await app.settle();
    app.http.expectOne('/accounts/me/sessions/s2').flush({ ok: true });
    await app.settle();
    app.http.expectOne('/accounts/me/sessions').flush([SESSIONS[0]]);
    await app.settle();
    expect(app.root().textContent).not.toContain('Chrome no Android');
  });

  it('desconectar os outros pede a senha e a manda', async () => {
    const app = await open('signed');
    submitFormWith(app, 'Desconectar os outros');
    await app.settle();
    expect(app.root().textContent).toContain('Escreva a sua senha para confirmar');
    app.http.expectNone('/accounts/me/logout-others');
    type(app, 'Para desconectar todos', 'uma senha longa');
    submitFormWith(app, 'Desconectar os outros');
    await app.settle();
    const request = app.http.expectOne('/accounts/me/logout-others');
    expect(request.request.body).toEqual({ password: 'uma senha longa' });
    request.flush({ ok: true });
    await app.settle();
    app.http.expectOne('/accounts/me/sessions').flush(SESSIONS);
    await app.settle();
  });

  it('troca a senha com a atual e a nova', async () => {
    const app = await open('signed');
    type(app, 'Senha atual', 'uma senha longa');
    type(app, 'Senha nova', 'nova senha longa');
    submitFormWith(app, 'Trocar a senha');
    await app.settle();
    const request = app.http.expectOne('/accounts/me/password');
    expect(request.request.body).toEqual({ current: 'uma senha longa', new: 'nova senha longa' });
    request.flush({ ok: true });
    await app.settle();
    app.http.expectOne('/accounts/me/sessions').flush(SESSIONS);
    await app.settle();
  });

  it('gera outro código com a senha e o mostra no alto', async () => {
    const app = await open('signed');
    const fields = Array.from(app.root().querySelectorAll('dv-field')).filter((f) =>
      f.textContent?.includes('Sua senha'),
    );
    const input = fields.at(-1)?.querySelector('input') as HTMLInputElement;
    input.value = 'uma senha longa';
    input.dispatchEvent(new Event('input'));
    submitFormWith(app, 'Gerar outro código');
    await app.settle();
    const request = app.http.expectOne('/accounts/me/recovery');
    request.flush({ recovery_code: 'NOVO-NOVO-NOVO-NOVO' });
    await app.settle();
    expect(app.root().textContent).toContain('Guarde o seu código de recuperação');
  });

  it('sair volta ao formulário de entrar', async () => {
    const app = await open('signed');
    button(app, 'Sair deste aparelho').click();
    await app.settle();
    app.http.expectOne('/accounts/logout').flush({ ok: true });
    await app.settle();
    expect(app.root().querySelector('h1')?.textContent).toContain('Entrar');
  });
});

describe('Conta: minhas mesas e perfil', () => {
  const MINE = {
    table_id: TABLE,
    campaign_id: 'sombra-do-vale',
    title: 'A Sombra do Vale',
    role: 'player',
    player_id: 'p2',
    player_name: 'Bia',
    phase: 'running',
    updated_at: 5,
  };

  it('sem mesas na conta explica como elas chegam aqui', async () => {
    const app = await open('signed', 'mesas');
    expect(app.root().querySelector('#titulo-minhas-mesas')?.textContent).toContain('(0)');
    expect(app.root().textContent).toContain('Nenhuma mesa na sua conta');
  });

  it('lista as mesas da conta e abrir guarda a mesa sem token e vai para ela', async () => {
    const app = await setup('/conta/mesas');
    app.http.expectOne('/accounts/me').flush(ANA);
    await app.settle();
    flushLists(app, [MINE]);
    await app.settle();
    expect(app.root().textContent).toContain('A Sombra do Vale');
    expect(app.root().textContent).toContain('como Bia');
    button(app, 'Abrir').click();
    await app.settle();
    expect(app.session.get(TABLE)).toMatchObject({
      token: null,
      playerId: 'p2',
      role: 'player',
      title: 'A Sombra do Vale',
      campaignId: 'sombra-do-vale',
    });
    expect(app.router.url).toBe(`/mesa/${TABLE}`);
    app.http.match(() => true); // a página da mesa faz as próprias leituras; aqui só importa a mesa ter aberto
  });

  it('a lista que falha mostra o erro e deixa tentar de novo', async () => {
    const app = await setup('/conta/mesas');
    app.http.expectOne('/accounts/me').flush(ANA);
    await app.settle();
    app.http.expectOne('/accounts/me/sessions').flush(SESSIONS);
    app.http.expectOne('/accounts/me/tables').flush(...failure('internal', 500));
    await app.settle();
    expect(app.root().textContent).toContain('O servidor falhou');
    button(app, 'Tentar de novo').click();
    await app.settle();
    app.http.expectOne('/accounts/me/tables').flush([MINE]);
    await app.settle();
    expect(app.root().textContent).toContain('A Sombra do Vale');
  });

  it('troca o nome para mostrar e confere o campo com o nome de hoje', async () => {
    const app = await open('signed', 'perfil');
    expect(field(app, 'Nome para mostrar').value).toBe('Ana');
    type(app, 'Nome para mostrar', '  Ana Maria ');
    submitFormWith(app, 'Salvar o nome');
    await app.settle();
    const rename = app.http.expectOne('/accounts/me');
    expect(rename.request.method).toBe('PUT');
    expect(rename.request.body).toEqual({ display_name: 'Ana Maria' });
    rename.flush({ ...ANA, display_name: 'Ana Maria' });
    await app.settle();
    expect(app.root().querySelector('#titulo-perfil')?.textContent).toContain('Ana Maria');
  });

  it('nome vazio não vai ao servidor', async () => {
    const app = await open('signed', 'perfil');
    type(app, 'Nome para mostrar', '   ');
    submitFormWith(app, 'Salvar o nome');
    await app.settle();
    expect(app.root().textContent).toContain('Escreva o nome que os outros vão ver');
    app.http.expectNone('/accounts/me');
  });
});

describe('Conta: trocar de conta na mesma página', () => {
  it('sair e entrar de novo não mostra as mesas da conta anterior enquanto carrega', async () => {
    const app = await open('signed', 'perfil');
    button(app, 'Sair deste aparelho').click();
    await app.settle();
    app.http.expectOne('/accounts/logout').flush({ ok: true });
    await app.settle();
    type(app, 'Usuário', 'bia');
    type(app, 'Senha', 'outra senha longa');
    submitFormWith(app, 'Entrar');
    await app.settle();
    app.http
      .expectOne('/accounts/login')
      .flush({ account: { ...ANA, handle: 'bia' }, recovery_code: null });
    await app.settle();
    await app.router.navigateByUrl('/conta/mesas');
    await app.settle();
    expect(app.root().textContent).not.toContain('Nenhuma mesa na sua conta'); // ainda carregando
    expect(app.root().textContent).toContain('Lendo as suas mesas');
    flushLists(app);
  });
});

describe('Conta: guardar assentos de convidado', () => {
  const entry = {
    token: 'segredo-do-convidado',
    playerId: 'p2',
    role: 'player' as const,
    title: 'Noite no Vale',
    savedAt: 1,
  };

  it('lista só as mesas com token de convidado e guarda na conta sem token local', async () => {
    const app = await setup('/conta/mesas');
    app.session.save(TABLE, entry);
    app.session.save('b'.repeat(16), { ...entry, token: null, title: 'Já na conta' });
    app.http.expectOne('/accounts/me').flush(ANA);
    await app.settle();
    flushLists(app);
    await app.settle();
    expect(app.root().textContent).toContain('Noite no Vale');
    expect(app.root().textContent).not.toContain('Já na conta');

    button(app, 'Guardar na conta').click();
    await confirmSheet(app, 'Guardar na conta');
    const claim = app.http.expectOne(`/tables/${TABLE}/claim`);
    expect(claim.request.headers.get('Authorization')).toBe('Bearer segredo-do-convidado');
    claim.flush({ table_id: TABLE });
    await app.settle();
    app.http.expectOne('/accounts/me/tables').flush([]); // a lista da conta se atualiza
    expect(app.session.get(TABLE)?.token).toBeNull();
    expect(app.session.tokenOf(TABLE)).toBeNull();
    expect(app.root().querySelector('#titulo-assentos')).toBeNull();
  });

  it('cancelar a folha não guarda nada nem chama o servidor', async () => {
    const app = await setup('/conta/mesas');
    app.session.save(TABLE, entry);
    app.http.expectOne('/accounts/me').flush(ANA);
    await app.settle();
    flushLists(app);
    await app.settle();
    button(app, 'Guardar na conta').click();
    await app.settle();
    const cancel = Array.from(
      document.querySelectorAll<HTMLButtonElement>('.dv-sheet__foot button'),
    ).find((b) => b.textContent?.includes('Cancelar'));
    cancel?.click();
    await app.settle();
    app.http.expectNone(`/tables/${TABLE}/claim`);
    expect(app.session.get(TABLE)?.token).toBe('segredo-do-convidado');
  });

  it('se o servidor recusa, o assento continua com o convidado e a tela explica', async () => {
    const app = await setup('/conta/mesas');
    app.session.save(TABLE, entry);
    app.http.expectOne('/accounts/me').flush(ANA);
    await app.settle();
    flushLists(app);
    await app.settle();
    button(app, 'Guardar na conta').click();
    await confirmSheet(app, 'Guardar na conta');
    app.http.expectOne(`/tables/${TABLE}/claim`).flush(...failure('account_already_seated', 409));
    await app.settle();
    expect(app.root().textContent).toContain('já tem outro assento');
    expect(app.session.get(TABLE)?.token).toBe('segredo-do-convidado');
  });
});

describe('Conta: amigos', () => {
  async function withFriends(friends: object): Promise<App> {
    const app = await setup('/conta/amigos');
    app.http.expectOne('/accounts/me').flush(ANA);
    await app.settle();
    flushLists(app, [], friends);
    await app.settle();
    return app;
  }

  it('sem amigos explica como chegar a eles e mostra o campo de pedido', async () => {
    const app = await open('signed', 'amigos');
    expect(app.root().querySelector('#titulo-amigos')?.textContent).toContain('(0)');
    expect(app.root().textContent).toContain('Você ainda não tem amigos aqui');
    expect(field(app, 'Pedir amizade pelo usuário').value).toBe('');
  });

  it('mostra pedidos recebidos, amigos e pedidos enviados, cada um com o nome da pessoa nas ações', async () => {
    const app = await withFriends({
      friends: [CAIO],
      incoming: [DORA],
      outgoing: [{ ...DORA, id: 'u4', handle: 'eva', display_name: 'Eva' }],
    });
    const text = app.root().textContent ?? '';
    expect(text).toContain('Pedidos para você');
    expect(text).toContain('Esperando resposta');
    expect(app.root().querySelector('[aria-label="Aceitar o pedido de Dora"]')).not.toBeNull();
    expect(app.root().querySelector('[aria-label="Desfazer a amizade com Caio"]')).not.toBeNull();
    expect(app.root().querySelector('[aria-label="Cancelar o pedido a Eva"]')).not.toBeNull();
  });

  it('pede amizade pelo usuário em minúsculas e mostra a lista que o servidor devolve', async () => {
    const app = await open('signed', 'amigos');
    type(app, 'Pedir amizade pelo usuário', '  CAIO ');
    submitFormWith(app, 'Pedir amizade');
    await app.settle();
    const ask = app.http.expectOne('/accounts/me/friends');
    expect(ask.request.method).toBe('POST');
    expect(ask.request.body).toEqual({ handle: 'caio' });
    ask.flush({ friends: [], incoming: [], outgoing: [CAIO] });
    await app.settle();
    expect(app.root().textContent).toContain('Esperando resposta');
    expect(field(app, 'Pedir amizade pelo usuário').value).toBe('');
  });

  it('usuário vazio não vai ao servidor e o erro do servidor aparece no campo', async () => {
    const app = await open('signed', 'amigos');
    submitFormWith(app, 'Pedir amizade');
    await app.settle();
    expect(app.root().textContent).toContain('Escreva o usuário da pessoa');
    app.http.expectNone('/accounts/me/friends');
    type(app, 'Pedir amizade pelo usuário', 'ninguem');
    submitFormWith(app, 'Pedir amizade');
    await app.settle();
    app.http.expectOne('/accounts/me/friends').flush(...failure('account_not_found', 404));
    await app.settle();
    expect(app.root().textContent).toContain('Não encontrei');
  });

  it('aceita um pedido recebido', async () => {
    const app = await withFriends({ friends: [], incoming: [CAIO], outgoing: [] });
    button(app, 'Aceitar').click();
    await app.settle();
    const accept = app.http.expectOne('/accounts/me/friends/u2/accept');
    expect(accept.request.method).toBe('POST');
    accept.flush({ friends: [CAIO], incoming: [], outgoing: [] });
    await app.settle();
    expect(app.root().querySelector('#titulo-amigos')?.textContent).toContain('(1)');
    expect(app.root().textContent).not.toContain('Pedidos para você');
  });

  it('recusar e cancelar apagam o vínculo sem confirmação', async () => {
    const app = await withFriends({ friends: [], incoming: [CAIO], outgoing: [DORA] });
    button(app, 'Recusar').click();
    await app.settle();
    app.http
      .expectOne('/accounts/me/friends/u2')
      .flush({ friends: [], incoming: [], outgoing: [DORA] });
    await app.settle();
    button(app, 'Cancelar pedido').click();
    await app.settle();
    const cancel = app.http.expectOne('/accounts/me/friends/u3');
    expect(cancel.request.method).toBe('DELETE');
    cancel.flush(NO_FRIENDS);
    await app.settle();
    expect(app.root().textContent).toContain('Você ainda não tem amigos aqui');
  });

  it('desfazer a amizade pede confirmação e cancelar a folha não chama o servidor', async () => {
    const app = await withFriends({ friends: [CAIO], incoming: [], outgoing: [] });
    button(app, 'Desfazer amizade').click();
    await app.settle();
    expect(document.querySelector('.dv-sheet__foot')).not.toBeNull();
    const cancel = Array.from(
      document.querySelectorAll<HTMLButtonElement>('.dv-sheet__foot button'),
    ).find((b) => b.textContent?.includes('Cancelar'));
    cancel?.click();
    await app.settle();
    app.http.expectNone('/accounts/me/friends/u2');
    button(app, 'Desfazer amizade').click();
    await confirmSheet(app, 'Desfazer amizade');
    app.http.expectOne('/accounts/me/friends/u2').flush(NO_FRIENDS);
    await app.settle();
    expect(app.root().textContent).not.toContain('Caio');
    expect(document.activeElement?.id).toBe('titulo-amigos');
  });

  it('falha ao responder mostra o erro e relê a lista', async () => {
    const app = await withFriends({ friends: [], incoming: [CAIO], outgoing: [] });
    button(app, 'Aceitar').click();
    await app.settle();
    app.http
      .expectOne('/accounts/me/friends/u2/accept')
      .flush(...failure('friendship_not_found', 404));
    await app.settle();
    app.http.expectOne('/accounts/me/friends').flush(NO_FRIENDS);
    await app.settle();
    expect(app.root().textContent).toContain('Você ainda não tem amigos aqui');
    expect(app.root().textContent).toContain('já não existe'); // o motivo da falha não some na releitura
    expect(document.activeElement?.id).toBe('titulo-amigos');
  });

  it('a lista longa mostra um teto e libera o resto em "ver todos"', async () => {
    const many = Array.from({ length: 10 }, (_, n) => ({
      id: `p${n}`,
      handle: `amigo${n}`,
      display_name: `Amigo ${n}`,
    }));
    const app = await withFriends({ friends: many, incoming: [], outgoing: [] });
    expect(app.root().querySelectorAll('#titulo-amigos ~ ul dv-record').length).toBe(8);
    button(app, 'Ver todos os 10 amigos').click();
    await app.settle();
    expect(app.root().textContent).not.toContain('Ver todos');
    expect(document.activeElement?.id).toBe('titulo-amigos');
    expect(app.root().querySelectorAll('#titulo-amigos ~ ul dv-record').length).toBe(10);
  });

  it('a leitura que falha deixa tentar de novo', async () => {
    const app = await setup('/conta/amigos');
    app.http.expectOne('/accounts/me').flush(ANA);
    await app.settle();
    app.http.expectOne('/accounts/me/sessions').flush(SESSIONS);
    app.http.expectOne('/accounts/me/tables').flush([]);
    app.http.expectOne('/accounts/me/friends').flush(...failure('internal', 500));
    await app.settle();
    button(app, 'Tentar de novo').click();
    await app.settle();
    app.http.expectOne('/accounts/me/friends').flush(NO_FRIENDS);
    await app.settle();
    expect(app.root().textContent).toContain('Você ainda não tem amigos aqui');
  });
});

describe('Conta: convites para mesas', () => {
  const INVITE = {
    table_id: TABLE,
    title: 'A Sombra do Vale',
    host_name: 'Dora',
    players: 2,
    created_at: 5,
  };

  async function withInvites(invites: unknown[]): Promise<App> {
    const app = await setup('/conta/convites');
    app.http.expectOne('/accounts/me').flush(ANA);
    await app.settle();
    flushLists(app, [], NO_FRIENDS, invites);
    await app.settle();
    return app;
  }

  it('sem convites a seção diz como eles chegam', async () => {
    const app = await open('signed', 'convites');
    expect(app.root().querySelector('#titulo-convites')).not.toBeNull();
    expect(app.root().textContent).toContain('Nenhum convite por enquanto');
  });

  it('mostra o convite com título, anfitrião e quantos já estão', async () => {
    const app = await withInvites([INVITE]);
    expect(app.root().querySelector('#titulo-convites')?.textContent).toContain('(1)');
    const text = app.root().textContent ?? '';
    expect(text).toContain('A Sombra do Vale');
    expect(text).toContain('anfitrião Dora');
    expect(text).toContain('2 jogadores');
    expect(
      app.root().querySelector('[aria-label="Entrar na mesa A Sombra do Vale"]'),
    ).not.toBeNull();
  });

  it('entrar guarda a mesa sem token e abre a mesa', async () => {
    const app = await withInvites([INVITE]);
    button(app, 'Entrar').click();
    await app.settle();
    const accept = app.http.expectOne(`/accounts/me/invites/${TABLE}/accept`);
    expect(accept.request.body).toEqual({});
    accept.flush({
      table_id: TABLE,
      campaign_id: 'sombra-do-vale',
      title: 'A Sombra do Vale',
      role: 'player',
      player_id: 'p2',
      player_name: 'Ana',
      phase: 'lobby',
      updated_at: 6,
    });
    await app.settle();
    expect(app.session.get(TABLE)).toMatchObject({ token: null, playerId: 'p2', role: 'player' });
    expect(app.router.url).toBe(`/mesa/${TABLE}`);
    app.http.match(() => true);
  });

  it('nome repetido na mesa abre o campo de nome na linha e entra com outro nome', async () => {
    const app = await withInvites([INVITE]);
    button(app, 'Entrar').click();
    await app.settle();
    app.http.expectOne(`/accounts/me/invites/${TABLE}/accept`).flush(...failure('name_taken', 409));
    await app.settle();
    expect(app.root().textContent).toContain('O seu nome já existe nessa mesa');
    expect(document.activeElement?.tagName).toBe('INPUT');
    type(app, 'Seu nome na mesa A Sombra do Vale', ' Ana Dois ');
    submitFormWith(app, 'Entrar com este nome');
    await app.settle();
    const again = app.http.expectOne(`/accounts/me/invites/${TABLE}/accept`);
    expect(again.request.body).toEqual({ name: 'Ana Dois' });
    again.flush(...failure('table_full', 409));
    await app.settle();
    expect(app.root().textContent).toContain('A mesa está cheia');
    app.http.expectOne('/accounts/me/invites').flush([INVITE]); // relê a lista sem apagar o motivo
    await app.settle();
    expect(app.root().textContent).toContain('A mesa está cheia');
    expect(document.activeElement?.id).toBe('titulo-convites'); // a linha mudou: o foco vai ao título
  });

  it('recusar tira a linha, relê a lista e devolve o foco', async () => {
    const app = await withInvites([INVITE]);
    button(app, 'Recusar').click();
    await app.settle();
    const del = app.http.expectOne(`/accounts/me/invites/${TABLE}`);
    expect(del.request.method).toBe('DELETE');
    del.flush({ ok: true });
    await app.settle();
    app.http.expectOne('/accounts/me/invites').flush([]);
    await app.settle();
    // Com o último convite a seção fica, vazia: o foco vai ao título dela, não ao corpo da página.
    expect(app.root().querySelector('#titulo-convites')).not.toBeNull();
    expect(app.root().textContent).toContain('Nenhum convite por enquanto');
    expect(document.activeElement?.id).toBe('titulo-convites');
  });

  it('convite que sumiu mostra o motivo e relê a lista', async () => {
    const app = await withInvites([INVITE]);
    button(app, 'Entrar').click();
    await app.settle();
    app.http
      .expectOne(`/accounts/me/invites/${TABLE}/accept`)
      .flush(...failure('invite_not_found', 404));
    await app.settle();
    app.http.expectOne('/accounts/me/invites').flush([]);
    await app.settle();
    expect(app.root().textContent).toContain('Esse convite já não existe');
  });
});

describe('Conta: meus personagens (biblioteca)', () => {
  const BIA = {
    id: 'lib1',
    name: 'Bia',
    system_id: 'default',
    attributes: { FOR: 3 },
    sheet: { classe: 'Ladino' },
    inventory: ['corda', 'lanterna'],
    origin_title: 'A Sombra do Vale',
    updated_at: 5,
  };

  async function withLibrary(characters: unknown[]): Promise<App> {
    const app = await setup('/conta/personagens');
    app.http.expectOne('/accounts/me').flush(ANA);
    await app.settle();
    flushLists(app, [], NO_FRIENDS, [], characters);
    await app.settle();
    return app;
  }

  it('vazia, explica como guardar um personagem', async () => {
    const app = await withLibrary([]);
    expect(app.root().querySelector('#titulo-biblioteca')?.textContent).toContain('(0)');
    expect(app.root().textContent).toContain('Guardar na biblioteca');
  });

  it('lista o personagem com a origem e o número de itens', async () => {
    const app = await withLibrary([BIA]);
    const text = app.root().textContent ?? '';
    expect(text).toContain('de A Sombra do Vale');
    expect(text).toContain('2 itens');
    expect(app.root().querySelector('[aria-label="Editar Bia"]')).not.toBeNull();
  });

  it('editar grava nome e inventário, sem mexer nos textos da ficha, e fecha a folha', async () => {
    const app = await withLibrary([BIA]);
    button(app, 'Editar').click();
    await app.settle();
    const name = document.querySelector<HTMLInputElement>('.dv-sheet input');
    const items = document.querySelector<HTMLTextAreaElement>('.dv-sheet textarea');
    found(name).value = 'Bia, a Ladina';
    found(name).dispatchEvent(new Event('input'));
    found(items).value = 'mapa\n\n  corda  ';
    found(items).dispatchEvent(new Event('input'));
    await app.settle();
    found(document.querySelector<HTMLButtonElement>('.dv-sheet button[type="submit"]')).click();
    await app.settle();
    const put = app.http.expectOne('/accounts/me/characters/lib1');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({
      name: 'Bia, a Ladina',
      sheet: { classe: 'Ladino' },
      inventory: ['mapa', 'corda'],
    });
    put.flush({ ...BIA, name: 'Bia, a Ladina', inventory: ['mapa', 'corda'] });
    await app.settle();
    expect(app.root().textContent).toContain('Bia, a Ladina');
    expect(document.querySelector('.dv-sheet')).toBeNull();
  });

  it('a recusa do servidor aparece na folha, que continua aberta', async () => {
    const app = await withLibrary([BIA]);
    button(app, 'Editar').click();
    await app.settle();
    found(document.querySelector<HTMLButtonElement>('.dv-sheet button[type="submit"]')).click();
    await app.settle();
    app.http.expectOne('/accounts/me/characters/lib1').flush(...failure('library_not_found', 404));
    await app.settle();
    expect(document.querySelector('.dv-sheet')?.textContent).toContain('já não está');
  });

  it('apagar pede confirmação, tira a linha e devolve o foco ao título', async () => {
    const app = await withLibrary([BIA]);
    button(app, 'Apagar').click();
    await confirmSheet(app, 'Apagar');
    const del = app.http.expectOne('/accounts/me/characters/lib1');
    expect(del.request.method).toBe('DELETE');
    del.flush({ ok: true });
    await app.settle();
    expect(app.root().querySelector('#titulo-biblioteca')?.textContent).toContain('(0)');
    expect(document.activeElement?.id).toBe('titulo-biblioteca');
  });

  it('cancelar a confirmação não chama o servidor', async () => {
    const app = await withLibrary([BIA]);
    button(app, 'Apagar').click();
    await confirmSheet(app, 'Voltar');
    app.http.expectNone('/accounts/me/characters/lib1');
    expect(document.activeElement?.id).not.toBe('titulo-biblioteca');
  });

  it('a leitura que falha deixa tentar de novo', async () => {
    const app = await setup('/conta/personagens');
    app.http.expectOne('/accounts/me').flush(ANA);
    await app.settle();
    app.http.expectOne('/accounts/me/sessions').flush(SESSIONS);
    app.http.expectOne('/accounts/me/tables').flush([]);
    app.http.expectOne('/accounts/me/characters').flush(...failure('internal', 500));
    await app.settle();
    button(app, 'Tentar de novo').click();
    await app.settle();
    app.http.expectOne('/accounts/me/characters').flush([BIA]);
    await app.settle();
    expect(app.root().textContent).toContain('2 itens');
  });

  it('com mais de seis, mostra seis e o resto vem em "Ver todos"', async () => {
    const many = Array.from({ length: 8 }, (_, n) => ({ ...BIA, id: `l${n}`, name: `Pers ${n}` }));
    const app = await withLibrary(many);
    expect(app.root().querySelectorAll('[aria-label^="Editar Pers"]').length).toBe(6);
    button(app, 'Ver todos os 8').click();
    await app.settle();
    expect(app.root().querySelectorAll('[aria-label^="Editar Pers"]').length).toBe(8);
  });

  it('a falha ao apagar mostra o motivo e relê a lista', async () => {
    const app = await withLibrary([BIA]);
    button(app, 'Apagar').click();
    await confirmSheet(app, 'Apagar');
    app.http.expectOne('/accounts/me/characters/lib1').flush(...failure('library_not_found', 404));
    await app.settle();
    app.http.expectOne('/accounts/me/characters').flush([]);
    await app.settle();
    expect(app.root().textContent).toContain('já não está na sua biblioteca');
  });

  it('voltar sem mudar nada fecha a folha; com mudança pede para confirmar o descarte', async () => {
    const app = await withLibrary([BIA]);
    button(app, 'Editar').click();
    await app.settle();
    const back = () =>
      Array.from(document.querySelectorAll<HTMLButtonElement>('.dv-sheet button')).find(
        (b) => b.textContent?.trim() === 'Voltar',
      );
    found(back()).click();
    await app.settle();
    expect(document.querySelector('.dv-sheet')).toBeNull();

    button(app, 'Editar').click();
    await app.settle();
    const name = found(document.querySelector<HTMLInputElement>('.dv-sheet input'));
    name.value = 'Outro nome';
    name.dispatchEvent(new Event('input'));
    await app.settle();
    found(back()).click();
    await app.settle();
    expect(document.body.textContent).toContain('Descartar as alterações?');
    await confirmSheet(app, 'Continuar editando');
    expect(document.querySelector('.dv-sheet input')).not.toBeNull(); // a edição segue aberta
    found(back()).click();
    await app.settle();
    await confirmSheet(app, 'Descartar');
    expect(document.querySelector('.dv-sheet')).toBeNull();
    app.http.expectNone('/accounts/me/characters/lib1');
  });

  it('"Ver todos" leva o foco ao primeiro personagem revelado', async () => {
    const many = Array.from({ length: 8 }, (_, n) => ({ ...BIA, id: `l${n}`, name: `Pers ${n}` }));
    const app = await withLibrary(many);
    button(app, 'Ver todos os 8').click();
    await app.settle();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Editar Pers 6');
  });
});
