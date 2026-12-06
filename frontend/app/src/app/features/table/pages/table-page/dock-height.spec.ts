import { Component, ElementRef, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { publishRailHeights } from './dock-height';

class FakeObserver {
  static last: FakeObserver | undefined;
  disconnected = false;
  observed: Element[] = [];
  constructor(readonly callback: () => void) {
    FakeObserver.last = this;
  }
  observe(target: Element): void {
    this.observed.push(target);
  }
  disconnect(): void {
    this.disconnected = true;
  }
}

@Component({
  template: '<div #above><div #layout><div #side></div><div #dock></div></div></div>',
})
class RailHost {
  readonly side = viewChild<ElementRef<HTMLElement>>('side');
  readonly dock = viewChild<ElementRef<HTMLElement>>('dock');

  constructor() {
    publishRailHeights(this.side, this.dock);
  }
}

describe('publishRailHeights', () => {
  const read = (name: string): string => document.documentElement.style.getPropertyValue(name);
  const names = ['--dv-rail-side-height', '--dv-rail-dock-height'];

  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', FakeObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    names.forEach((name) => document.documentElement.style.removeProperty(name));
  });

  /** `wide` e `three`: o que o CSS da mesa diz da disposição (`--table-wide` e `--table-three`). */
  async function mount(wide = true, three = false) {
    const fixture = TestBed.createComponent(RailHost);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const layout = (root.firstElementChild as HTMLElement).firstElementChild as HTMLElement;
    const [side, dock] = Array.from(layout.children) as [HTMLElement, HTMLElement];
    side.style.setProperty('--table-wide', wide ? '1' : '0');
    side.style.setProperty('--table-three', three ? '1' : '0');
    Object.defineProperty(side, 'offsetHeight', { value: 400, configurable: true });
    Object.defineProperty(dock, 'offsetHeight', { value: 100, configurable: true });
    window.dispatchEvent(new Event('resize')); // o efeito já rodou: refaz a medida com as medidas combinadas
    await fixture.whenStable();
    return { fixture };
  }

  it('na tela larga publica as alturas da cena e da barra', async () => {
    await mount();
    expect(read('--dv-rail-side-height')).toBe('400px');
    expect(read('--dv-rail-dock-height')).toBe('100px');
  });

  it('observa a cena e a barra, e refaz a medida quando a janela muda de tamanho', async () => {
    await mount();
    expect(FakeObserver.last?.observed.length).toBe(2);
  });

  it('na disposição estreita não há lateral: tudo zero', async () => {
    await mount(false);
    expect(read('--dv-rail-dock-height')).toBe('0px');
  });

  it('avisa na raiz quando a mesa está em três colunas, e só então', async () => {
    const root = document.documentElement;
    const two = await mount();
    expect(root.hasAttribute('data-table-three')).toBe(false);
    two.fixture.destroy();
    const three = await mount(true, true);
    expect(root.hasAttribute('data-table-three')).toBe(true);
    three.fixture.destroy();
    expect(root.hasAttribute('data-table-three')).toBe(false); // ao sair da mesa, some
  });

  it('ao destruir, para de observar e limpa as medidas', async () => {
    const { fixture } = await mount();
    fixture.destroy();
    expect(FakeObserver.last?.disconnected).toBe(true);
    names.forEach((name) => expect(read(name)).toBe(''));
  });
});
