import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SESSION_STORAGE } from '../session/session-store';
import { apiInterceptor } from '../api/api.interceptor';
import { AccountStore } from './account-store';

const ANA = { id: 'u1', handle: 'ana', display_name: 'Ana' };

describe('AccountStore', () => {
  let store: AccountStore;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([apiInterceptor])),
        provideHttpClientTesting(),
        { provide: SESSION_STORAGE, useValue: null },
      ],
    });
    store = TestBed.inject(AccountStore);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function loadWith(status: number, code?: string): Promise<void> {
    const loaded = store.load();
    const request = http.expectOne('/accounts/me');
    if (status === 200) {
      request.flush(ANA);
    } else {
      request.flush({ error: { code: code ?? 'x', message: 'm' } }, { status, statusText: 'erro' });
    }
    await loaded;
  }

  it('começa sem saber e vira logado quando o servidor conhece a sessão', async () => {
    expect(store.state()).toBe('unknown');
    await loadWith(200);
    expect(store.state()).toBe('signed');
    expect(store.account()?.handle).toBe('ana');
  });

  it('401 é só "sem sessão"', async () => {
    await loadWith(401, 'unauthorized');
    expect(store.state()).toBe('anonymous');
  });

  it('conexão insegura e servidor sem contas são estados à parte', async () => {
    await loadWith(403, 'https_required');
    expect(store.state()).toBe('insecure');
    await loadWith(404, 'not_found');
    expect(store.state()).toBe('unavailable');
    await loadWith(500, 'internal');
    expect(store.state()).toBe('failed');
  });

  it('o código de recuperação do cadastro fica na memória até a pessoa dizer que o guardou', async () => {
    const signed = store.signup({
      handle: 'ana',
      display_name: 'Ana',
      password: 'uma senha longa',
    });
    http.expectOne('/accounts').flush({ account: ANA, recovery_code: 'AAAA-BBBB-CCCC-DDDD' });
    await signed;
    expect(store.state()).toBe('signed');
    expect(store.recoveryCode()).toBe('AAAA-BBBB-CCCC-DDDD');
    store.dismissRecoveryCode();
    expect(store.recoveryCode()).toBeNull();
  });

  it('entrar não traz código de recuperação', async () => {
    const done = store.login('ana', 'uma senha longa');
    http.expectOne('/accounts/login').flush({ account: ANA, recovery_code: null });
    await done;
    expect(store.signedIn()).toBe(true);
    expect(store.recoveryCode()).toBeNull();
  });

  it('sair, ou encerrar o aparelho atual, volta ao anônimo e esquece o código', async () => {
    await loadWith(200);
    const out = store.logout();
    http.expectOne('/accounts/logout').flush({ ok: true });
    await out;
    expect(store.state()).toBe('anonymous');
    expect(store.account()).toBeNull();

    await loadWith(200);
    const revoked = store.revoke({
      id: 's1',
      label: '',
      created_at: 1,
      last_seen_at: 1,
      current: true,
    });
    http.expectOne('/accounts/me/sessions/s1').flush({ ok: true });
    await revoked;
    expect(store.state()).toBe('anonymous');
  });

  it('encerrar o aparelho de outro não desloga este', async () => {
    await loadWith(200);
    const revoked = store.revoke({
      id: 's2',
      label: '',
      created_at: 1,
      last_seen_at: 1,
      current: false,
    });
    http.expectOne('/accounts/me/sessions/s2').flush({ ok: true });
    await revoked;
    expect(store.state()).toBe('signed');
  });

  it('gerar outro código guarda o novo para a tela mostrar', async () => {
    const issued = store.renewRecoveryCode('uma senha longa');
    http.expectOne('/accounts/me/recovery').flush({ recovery_code: 'NOVO-NOVO-NOVO-NOVO' });
    await issued;
    expect(store.recoveryCode()).toBe('NOVO-NOVO-NOVO-NOVO');
  });
});
