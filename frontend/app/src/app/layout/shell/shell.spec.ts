import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, TitleStrategy, provideRouter } from '@angular/router';
import { SESSION_STORAGE } from '@core/session/session-store';
import { SIDEBAR_KEY } from '../sidebar/sidebar-state';
import { Title } from '@angular/platform-browser';
import { PageTitle } from './page-title';
import { RoutePending } from './route-pending';
import { Shell } from './shell';

@Component({ template: '<h1>Entrar na mesa</h1><p>texto</p>' })
class Page {}

describe('Shell', () => {
  async function render(): Promise<HTMLElement> {
    await TestBed.configureTestingModule({
      imports: [Shell],
      providers: [provideRouter([])],
    }).compileComponents();
    const fixture = TestBed.createComponent(Shell);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('mostra a marca como link para a página inicial', async () => {
    const root = await render();
    const brand = root.querySelector('a.shell__brand');
    expect(brand?.querySelector('.word')?.textContent).toBe('Devaneio');
    expect(brand?.getAttribute('aria-label')).toBe('Devaneio, início');
    expect(brand?.getAttribute('href')).toBe('/');
  });

  it('tem o menu da conta no cabeçalho', async () => {
    const root = await render();
    expect(root.querySelector('header dv-account-menu')).not.toBeNull();
  });

  it('tem um marco de conteúdo principal com o roteador dentro', async () => {
    const root = await render();
    const main = root.querySelector('main#conteudo');
    expect(main).not.toBeNull();
    expect(main?.querySelector('router-outlet')).not.toBeNull();
    expect(root.querySelector('header')).not.toBeNull();
  });

  it('o link de pular leva o foco ao conteúdo sem mexer na rota', async () => {
    const root = await render();
    const skip = root.querySelector('a.dv-skip') as HTMLAnchorElement;
    expect(skip.textContent?.trim()).toBe('Pular para o conteúdo');
    skip.click();
    expect(document.activeElement).toBe(root.querySelector('main#conteudo'));
  });

  it('depois de navegar, o foco vai para o h1 da nova tela', async () => {
    await TestBed.configureTestingModule({
      imports: [Shell],
      providers: [provideRouter([{ path: 'x', component: Page, title: 'Entrar na mesa' }])],
    }).compileComponents();
    const fixture = TestBed.createComponent(Shell);
    await fixture.whenStable();
    await TestBed.inject(Router).navigateByUrl('/x');
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 5));
    const h1 = (fixture.nativeElement as HTMLElement).querySelector('h1');
    expect(h1).not.toBeNull();
    expect(document.activeElement).toBe(h1);
  });

  it('o título do documento é "Tela · Devaneio", ou só "Devaneio" sem título de rota', async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'a', component: Page, title: 'Convite' },
          { path: 'b', component: Page },
        ]),
        { provide: TitleStrategy, useExisting: PageTitle },
      ],
    }).compileComponents();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/a');
    expect(TestBed.inject(Title).getTitle()).toBe('Convite · Devaneio');
    await router.navigateByUrl('/b');
    expect(TestBed.inject(Title).getTitle()).toBe('Devaneio');
  });
});

describe('Shell: a cobertura da troca de tela', () => {
  const visible = signal(false);
  const busy = signal(false);

  function mount() {
    visible.set(false);
    busy.set(false);
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    TestBed.overrideComponent(Shell, {
      set: { providers: [{ provide: RoutePending, useValue: { visible, busy } }] },
    });
    const fixture = TestBed.createComponent(Shell);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('sem troca em curso, não há cobertura e a região principal não está ocupada', () => {
    const { el } = mount();
    expect(el.querySelector('.shell__cover')).toBeNull();
    expect(el.querySelector('main')?.getAttribute('aria-busy')).toBeNull();
  });

  it('com troca em curso, a chave cobre a página, a região fica ocupada e o leitor de tela ouve "Abrindo…"', () => {
    const { fixture, el } = mount();
    visible.set(true);
    busy.set(true);
    fixture.detectChanges();
    expect(el.querySelector('.shell__cover')?.getAttribute('aria-hidden')).toBe('true');
    expect(el.querySelector('.shell__cover .key')).not.toBeNull();
    expect(el.querySelector('.shell__cover dv-state')?.classList.contains('state--waiting')).toBe(
      false,
    );
    expect(el.querySelector('main')?.getAttribute('aria-busy')).toBe('true');
    expect(el.querySelector('[role="status"].dv-visually-hidden')?.textContent).toContain(
      'Abrindo…',
    );
  });

  it('enquanto a chave cobre a página, a rolagem do documento fica travada; ao sair, destrava', () => {
    const { fixture } = mount();
    const root = document.documentElement;
    expect(root.classList.contains('dv-scroll-locked')).toBe(false);
    visible.set(true);
    fixture.detectChanges();
    expect(root.classList.contains('dv-scroll-locked')).toBe(true);
    visible.set(false);
    fixture.detectChanges();
    expect(root.classList.contains('dv-scroll-locked')).toBe(false);
  });

  it('a chave entra com a página no topo: uma tela rolada não deixa a chave no meio da rolagem', () => {
    const { fixture } = mount();
    const root = document.documentElement;
    root.scrollTop = 250;
    visible.set(true);
    fixture.detectChanges();
    expect(root.scrollTop).toBe(0);
  });

  it('destruir o shell com a chave à vista não deixa a rolagem travada', () => {
    const { fixture } = mount();
    visible.set(true);
    fixture.detectChanges();
    fixture.destroy();
    expect(document.documentElement.classList.contains('dv-scroll-locked')).toBe(false);
  });
});

describe('Shell: a barra lateral e o botão do cabeçalho', () => {
  class Memory {
    readonly data = new Map<string, string>();
    getItem(key: string): string | null {
      return this.data.get(key) ?? null;
    }
    setItem(key: string, value: string): void {
      this.data.set(key, value);
    }
  }
  const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  /** `docked`: uma janela larga o bastante para a barra ficar fixa ao lado da página (56rem). */
  async function mount(docked: boolean, storage = new Memory()) {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: docked && query === '(min-width: 56rem)',
    }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: Page }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SESSION_STORAGE, useValue: storage },
      ],
    });
    const fixture = TestBed.createComponent(Shell);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const toggle = () => el.querySelector('button.shell__toggle') as HTMLButtonElement;
    const side = () => el.querySelector('dv-sidebar') as HTMLElement;
    return { fixture, el, toggle, side, storage };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    document.querySelectorAll('.cdk-overlay-container').forEach((el) => el.replaceChildren());
  });

  it('a barra está na tela, com a marca dentro, e o botão fica no cabeçalho antes da marca', async () => {
    const { el, toggle, side } = await mount(true);
    expect(side().querySelector('nav[aria-label="Navegação principal"]')).not.toBeNull();
    expect(side().querySelector('a.side__brand')).not.toBeNull();
    const header = el.querySelector('header');
    expect(header?.contains(toggle())).toBe(true);
    expect(toggle().nextElementSibling?.classList.contains('shell__brand')).toBe(true);
  });

  describe('no computador', () => {
    it('o botão recolhe e abre a barra, diz o estado e guarda a escolha', async () => {
      const { fixture, toggle, side, storage } = await mount(true);
      expect(toggle().getAttribute('aria-label')).toBe('Recolher a barra lateral');
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(toggle().getAttribute('aria-controls')).toBe(side().id);
      expect(side().classList.contains('sidebar--collapsed')).toBe(false);

      toggle().click();
      await fixture.whenStable();
      expect(toggle().getAttribute('aria-label')).toBe('Abrir a barra lateral');
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(side().classList.contains('sidebar--collapsed')).toBe(true);
      expect(storage.data.get(SIDEBAR_KEY)).toBe('collapsed');

      toggle().click();
      await fixture.whenStable();
      expect(side().classList.contains('sidebar--collapsed')).toBe(false);
    });

    it('volta recolhida quando a pessoa a deixou assim', async () => {
      const storage = new Memory();
      storage.data.set(SIDEBAR_KEY, 'collapsed');
      const { toggle, side } = await mount(true, storage);
      expect(side().classList.contains('sidebar--collapsed')).toBe(true);
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
    });

    it('Ctrl+B faz o mesmo que o botão', async () => {
      const { fixture, side } = await mount(true);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true }));
      await fixture.whenStable();
      expect(side().classList.contains('sidebar--collapsed')).toBe(true);
    });

    it('publica a largura da barra na raiz, para o que fica preso à janela, e limpa ao sair', async () => {
      class Observer {
        static last: Observer | undefined;
        constructor(readonly callback: () => void) {
          Observer.last = this;
        }
        observe = vi.fn();
        disconnect = vi.fn();
      }
      vi.stubGlobal('ResizeObserver', Observer);
      const { fixture, side } = await mount(true);
      side().getBoundingClientRect = () => ({ width: 240 }) as DOMRect;
      Observer.last?.callback();
      expect(document.documentElement.style.getPropertyValue('--dv-side-width')).toBe('240px');
      fixture.destroy();
      expect(document.documentElement.style.getPropertyValue('--dv-side-width')).toBe('');
    });

    it('não abre gaveta nenhuma', async () => {
      const { fixture, toggle } = await mount(true);
      toggle().click();
      await fixture.whenStable();
      await tick();
      expect(document.querySelector('.dv-sheet--side')).toBeNull();
    });
  });

  describe('no celular', () => {
    it('o botão abre a gaveta da esquerda com a mesma barra, sempre aberta, e sem aria-controls', async () => {
      const { fixture, toggle } = await mount(false);
      expect(toggle().getAttribute('aria-label')).toBe('Abrir a barra lateral');
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(toggle().hasAttribute('aria-controls')).toBe(false);
      toggle().click();
      await fixture.whenStable();
      await tick();
      const drawer = document.querySelector('.dv-sheet--side');
      expect(drawer).not.toBeNull();
      expect(drawer?.querySelector('nav[aria-label="Navegação principal"]')).not.toBeNull();
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(drawer?.querySelector('dv-sidebar')?.classList.contains('sidebar--collapsed')).toBe(
        false,
      );
    });

    it('escolher um destino fecha a gaveta e leva até ele', async () => {
      const { fixture, toggle } = await mount(false);
      toggle().click();
      await fixture.whenStable();
      await tick();
      const campaigns = document.querySelector('.dv-sheet--side a[href="/"]') as HTMLAnchorElement;
      campaigns.click();
      await fixture.whenStable();
      await tick();
      expect(document.querySelector('.dv-sheet--side')).toBeNull();
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(TestBed.inject(Router).url).toBe('/');
    });

    it('a gaveta tem o próprio botão de fechar', async () => {
      const { fixture, toggle } = await mount(false);
      toggle().click();
      await fixture.whenStable();
      await tick();
      (
        document.querySelector(
          '.dv-sheet--side [aria-label="Fechar a barra lateral"]',
        ) as HTMLButtonElement
      ).click();
      await tick();
      await fixture.whenStable();
      expect(document.querySelector('.dv-sheet--side')).toBeNull();
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
    });

    it('Ctrl+B com a gaveta aberta a fecha, e o botão volta a dizer a verdade', async () => {
      const { fixture, toggle } = await mount(false);
      toggle().click();
      await fixture.whenStable();
      await tick();
      expect(document.querySelector('.dv-sheet--side')).not.toBeNull();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true }));
      await tick();
      await fixture.whenStable();
      await tick();
      expect(document.querySelector('.dv-sheet--side')).toBeNull();
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
    });

    it('Esc fecha a gaveta, e o botão pode abri-la de novo', async () => {
      const { fixture, toggle } = await mount(false);
      toggle().click();
      await fixture.whenStable();
      await tick();
      document
        .querySelector('.dv-sheet--side')
        ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await tick();
      await fixture.whenStable();
      expect(document.querySelector('.dv-sheet--side')).toBeNull();
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      toggle().click();
      await fixture.whenStable();
      await tick();
      expect(document.querySelector('.dv-sheet--side')).not.toBeNull();
    });
  });
});
