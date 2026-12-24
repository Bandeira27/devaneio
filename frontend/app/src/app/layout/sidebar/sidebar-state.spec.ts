import { TestBed } from '@angular/core/testing';
import { SESSION_STORAGE } from '@core/session/session-store';
import { SIDEBAR_KEY, SidebarState } from './sidebar-state';

class FakeStorage {
  readonly data = new Map<string, string>();
  fail = false;
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.fail) {
      throw new Error('cheio');
    }
    this.data.set(key, value);
  }
}

function state(storage: FakeStorage | null): SidebarState {
  TestBed.configureTestingModule({ providers: [{ provide: SESSION_STORAGE, useValue: storage }] });
  return TestBed.inject(SidebarState);
}

/** Uma tela larga o bastante para a barra ficar fixa (a partir de 56rem), ou o celular. */
const screen = (docked: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: docked && query === '(min-width: 56rem)',
  }));

function key(init: KeyboardEventInit): KeyboardEvent {
  return new KeyboardEvent('keydown', { cancelable: true, ...init });
}

afterEach(() => vi.unstubAllGlobals());

describe('o estado da barra lateral', () => {
  it('começa aberta e fechada no celular', () => {
    const sidebar = state(new FakeStorage());
    expect(sidebar.collapsed()).toBe(false);
    expect(sidebar.mobileOpen()).toBe(false);
  });

  describe('no computador', () => {
    beforeEach(() => screen(true));

    it('alterna entre aberta e recolhida e guarda a escolha', () => {
      const storage = new FakeStorage();
      const sidebar = state(storage);
      sidebar.toggle();
      expect(sidebar.collapsed()).toBe(true);
      expect(storage.data.get(SIDEBAR_KEY)).toBe('collapsed');
      sidebar.toggle();
      expect(sidebar.collapsed()).toBe(false);
      expect(storage.data.get(SIDEBAR_KEY)).toBe('expanded');
    });

    it('numa tela que precisa da largura começa recolhida, abre pelo botão e não mexe na escolha guardada', () => {
      const storage = new FakeStorage();
      const sidebar = state(storage);
      sidebar.setTight(true);
      expect(sidebar.collapsed()).toBe(true);
      sidebar.toggle();
      expect(sidebar.collapsed()).toBe(false);
      sidebar.setTight(true); // trocar de item no editor não recolhe o que a pessoa abriu
      expect(sidebar.collapsed()).toBe(false);
      sidebar.setTight(false);
      expect(sidebar.collapsed()).toBe(false);
      expect(storage.data.has(SIDEBAR_KEY)).toBe(false);
      sidebar.setTight(true);
      expect(sidebar.collapsed()).toBe(true);
    });

    it('não mexe na folha do celular', () => {
      const sidebar = state(new FakeStorage());
      sidebar.toggle();
      expect(sidebar.mobileOpen()).toBe(false);
    });
  });

  describe('no celular', () => {
    beforeEach(() => screen(false));

    it('abre e fecha a folha sem mexer na escolha do computador', () => {
      const storage = new FakeStorage();
      const sidebar = state(storage);
      sidebar.toggle();
      expect(sidebar.mobileOpen()).toBe(true);
      sidebar.toggle();
      expect(sidebar.mobileOpen()).toBe(false);
      expect(sidebar.collapsed()).toBe(false);
      expect(storage.data.size).toBe(0);
    });

    it('fecha a folha ao navegar', () => {
      const sidebar = state(new FakeStorage());
      sidebar.toggle();
      sidebar.closeMobile();
      expect(sidebar.mobileOpen()).toBe(false);
    });
  });

  describe('a escolha guardada', () => {
    it('volta recolhida na próxima visita', () => {
      const storage = new FakeStorage();
      storage.data.set(SIDEBAR_KEY, 'collapsed');
      expect(state(storage).collapsed()).toBe(true);
    });

    it('um valor estranho vale como aberta', () => {
      const storage = new FakeStorage();
      storage.data.set(SIDEBAR_KEY, '{"x":1}');
      expect(state(storage).collapsed()).toBe(false);
    });

    it('sem armazenamento, ou cheio, segue na memória da aba', () => {
      screen(true);
      const none = state(null);
      none.toggle();
      expect(none.collapsed()).toBe(true);

      TestBed.resetTestingModule();
      const full = new FakeStorage();
      full.fail = true;
      const sidebar = state(full);
      sidebar.toggle();
      expect(sidebar.collapsed()).toBe(true);
    });
  });

  describe('o atalho Ctrl+B', () => {
    beforeEach(() => screen(true));

    it('alterna a barra e segura o evento', () => {
      const sidebar = state(new FakeStorage());
      const event = key({ key: 'b', ctrlKey: true });
      sidebar.onKeydown(event);
      expect(sidebar.collapsed()).toBe(true);
      expect(event.defaultPrevented).toBe(true);
    });

    it('vale com Cmd (Mac) e com B maiúsculo por Caps Lock', () => {
      const sidebar = state(new FakeStorage());
      sidebar.onKeydown(key({ key: 'B', metaKey: true }));
      expect(sidebar.collapsed()).toBe(true);
    });

    it('ignora a tecla sozinha, outras teclas e outras combinações', () => {
      const sidebar = state(new FakeStorage());
      for (const init of [
        { key: 'b' },
        { key: 'k', ctrlKey: true },
        { key: 'b', ctrlKey: true, shiftKey: true },
        { key: 'b', ctrlKey: true, altKey: true },
      ]) {
        const event = key(init);
        sidebar.onKeydown(event);
        expect(event.defaultPrevented).toBe(false);
      }
      expect(sidebar.collapsed()).toBe(false);
    });

    it('deixa o negrito de um campo editável em paz', () => {
      const sidebar = state(new FakeStorage());
      const editable = document.createElement('div');
      Object.defineProperty(editable, 'isContentEditable', { value: true });
      const event = key({ key: 'b', ctrlKey: true });
      Object.defineProperty(event, 'target', { value: editable });
      sidebar.onKeydown(event);
      expect(sidebar.collapsed()).toBe(false);
      expect(event.defaultPrevented).toBe(false);
    });
  });

  describe('acompanhar a janela', () => {
    it('diz se a barra cabe fixa e muda quando a janela muda', () => {
      let listener: ((event: MediaQueryListEvent) => void) | null = null;
      vi.stubGlobal('matchMedia', () => ({
        matches: true,
        addEventListener: (_: string, fn: (event: MediaQueryListEvent) => void) => (listener = fn),
        removeEventListener: () => undefined,
      }));
      const sidebar = state(new FakeStorage());
      expect(sidebar.docked()).toBe(true);
      (listener as unknown as (event: MediaQueryListEvent) => void)({
        matches: false,
      } as MediaQueryListEvent);
      expect(sidebar.docked()).toBe(false);
    });
  });
});
