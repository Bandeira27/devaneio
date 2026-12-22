import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AccountStore } from '@core/account/account-store';
import { AccountMenu } from './account-menu';
import { byRole } from '../../testing/query';

describe('AccountMenu', () => {
  async function render(setup: (store: AccountStore) => void = () => undefined) {
    await TestBed.configureTestingModule({
      imports: [AccountMenu],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    setup(TestBed.inject(AccountStore));
    const fixture = TestBed.createComponent(AccountMenu);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const settle = async (): Promise<void> => {
      fixture.detectChanges();
      await fixture.whenStable();
    };
    return { root, settle };
  }

  const signed = (store: AccountStore): void => {
    store.account.set({ id: 'u1', handle: 'ana', display_name: 'Ana Maria' });
    store.state.set('signed');
  };

  const trigger = (root: HTMLElement): HTMLButtonElement =>
    root.querySelector('button[aria-haspopup="menu"]') as HTMLButtonElement;
  const items = (root: HTMLElement): HTMLElement[] =>
    Array.from(root.querySelectorAll<HTMLElement>('[role="menuitem"]'));

  it('enquanto o servidor não respondeu, o canto fica vazio', async () => {
    const { root } = await render();
    expect(root.textContent?.trim()).toBe('');
  });

  it('sem conta oferece Entrar, que leva a /conta', async () => {
    const { root } = await render((store) => store.state.set('anonymous'));
    const enter = root.querySelector('a') as HTMLAnchorElement;
    expect(enter.textContent).toContain('Entrar');
    expect(enter.getAttribute('href')).toBe('/conta');
  });

  it('com conta mostra o nome e o usuário no botão, e o menu começa fechado', async () => {
    const { root } = await render(signed);
    expect(trigger(root).textContent).toContain('Ana Maria');
    expect(trigger(root).textContent).toContain('@ana');
    expect(trigger(root).getAttribute('aria-expanded')).toBe('false');
    expect(root.querySelector('[role="menu"]')).toBeNull();
  });

  it('o botão tem nome acessível mesmo quando o nome some da tela (celular), e ele contém o texto visível', async () => {
    const { root } = await render(signed);
    const label = trigger(root).getAttribute('aria-label') ?? '';
    expect(label).toContain('Ana Maria @ana'); // o rótulo contém o texto visível (WCAG 2.5.3)
    expect(label).toContain('menu da conta');
  });

  it('abre o menu com as áreas da conta e Sair, cada área ligada à sua seção', async () => {
    const { root, settle } = await render(signed);
    trigger(root).click();
    await settle();
    expect(trigger(root).getAttribute('aria-expanded')).toBe('true');
    expect(items(root).map((item) => item.textContent?.trim())).toEqual([
      'Minha conta',
      'Amigos',
      'Convites',
      'Meus personagens',
      'Sair',
    ]);
    expect(items(root)[0]?.getAttribute('href')).toBe('/conta/perfil');
    expect(items(root)[3]?.getAttribute('href')).toBe('/conta/personagens');
  });

  it('Esc fecha o menu e devolve o foco ao botão', async () => {
    const { root, settle } = await render(signed);
    document.body.append(root);
    trigger(root).click();
    await settle();
    items(root)[1]?.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle();
    expect(root.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger(root));
    root.remove();
  });

  it('a seta para baixo abre o menu no primeiro item, e as setas andam em roda pelos itens', async () => {
    const { root, settle } = await render(signed);
    document.body.append(root);
    trigger(root).focus();
    trigger(root).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await settle();
    await Promise.resolve();
    expect(document.activeElement).toBe(items(root)[0]);
    const menu = root.querySelector('[role="menu"]') as HTMLElement;
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.activeElement).toBe(items(root).at(-1));
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(document.activeElement).toBe(items(root)[0]);
    root.remove();
  });

  it('clicar fora fecha o menu', async () => {
    const { root, settle } = await render(signed);
    document.body.append(root);
    trigger(root).click();
    await settle();
    document.body.click();
    await settle();
    expect(root.querySelector('[role="menu"]')).toBeNull();
    root.remove();
  });

  it('Sair encerra a sessão e leva ao início', async () => {
    const { root, settle } = await render(signed);
    const http = TestBed.inject(HttpTestingController);
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    trigger(root).click();
    await settle();
    items(root).at(-1)?.click();
    await settle();
    http.expectOne('/accounts/logout').flush({ ok: true });
    await settle();
    await Promise.resolve();
    expect(TestBed.inject(AccountStore).state()).toBe('anonymous');
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('endereço inseguro troca a entrada por um botão que explica, sem formulário', async () => {
    const { root, settle } = await render((store) => store.state.set('insecure'));
    const button = byRole(root, 'button', 'Sem conta aqui') as HTMLButtonElement;
    expect(button.textContent).toContain('Sem conta aqui');
    // No celular o texto some da vista; o nome acessível fica.
    expect(button.getAttribute('aria-label')).toBe('Sem conta aqui');
    expect(root.querySelector('#aviso-conta')).toBeNull();
    button.click();
    await settle();
    expect(root.querySelector('#aviso-conta')?.textContent).toContain('não é seguro');
  });

  it('servidor sem contas explica que o jogo segue como convidado', async () => {
    const { root, settle } = await render((store) => store.state.set('unavailable'));
    byRole(root, 'button', 'Sem conta aqui')?.click();
    await settle();
    expect(root.querySelector('#aviso-conta')?.textContent).toContain('não ligou as contas');
  });
});
