import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { FeedDraft, FeedEvent, FeedItem, RollScene } from '@shared/game/feed';
import { FeedList } from './feed-list';

function event(index: number): FeedItem {
  return {
    type: 'event',
    key: `e${index}`,
    index,
    turn: 1,
    kind: 'check',
    narration: `prosa ${index}`,
    note: `nota ${index}`,
    seal: null,
    d20: null,
    d6: null,
    fallen: null,
    fade: 0,
  };
}

@Component({
  imports: [FeedList],
  template: `<dv-feed-list
    [items]="items()"
    [loaded]="loaded()"
    [openAtTop]="openAtTop()"
    [scene]="scene()"
    [draft]="draft()"
    [still]="still()"
    (sceneClosed)="closed.update((keys) => [...keys, $event])"
  />`,
})
class Host {
  readonly items = signal<FeedItem[]>([event(0)]);
  readonly loaded = signal(false);
  readonly openAtTop = signal(false);
  readonly scene = signal<RollScene | null>(null);
  readonly draft = signal<FeedDraft | null>(null);
  readonly closed = signal<string[]>([]);
  readonly still = signal<ReadonlySet<string>>(new Set());
}

describe('FeedList', () => {
  let scrolled: ReturnType<typeof vi.fn>;
  let reduced = false;

  beforeEach(() => {
    reduced = false;
    scrolled = vi.fn();
    Element.prototype.scrollIntoView =
      scrolled as unknown as typeof Element.prototype.scrollIntoView;
    vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  async function loaded() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    fixture.componentInstance.loaded.set(true);
    await fixture.whenStable();
    await Promise.resolve();
    scrolled.mockClear();
    return { fixture, host: fixture.componentInstance, root: fixture.nativeElement as HTMLElement };
  }

  describe('a abertura', () => {
    async function open(openAtTop: boolean) {
      const fixture = TestBed.createComponent(Host);
      fixture.componentInstance.openAtTop.set(openAtTop);
      await fixture.whenStable();
      await Promise.resolve();
    }

    it('abre no fim da história', async () => {
      await open(false);
      expect(scrolled).toHaveBeenCalledWith({ block: 'end', behavior: 'auto' });
    });

    it('com a partida terminada abre no alto, onde mora o cartão de desfecho', async () => {
      await open(true);
      expect(scrolled).not.toHaveBeenCalled();
    });
  });

  it('a carga inicial entra sem animar', async () => {
    const { root } = await loaded();
    expect(root.querySelectorAll('.feed__event--new').length).toBe(0);
  });

  it('o item que aparece depois anima e a tela vai até ele, de forma suave', async () => {
    const { fixture, host, root } = await loaded();
    host.items.set([event(0), event(1)]);
    await fixture.whenStable();
    await Promise.resolve();
    expect(root.querySelectorAll('.feed__event--new').length).toBe(1);
    expect((scrolled.mock.contexts.at(-1) as HTMLElement).getAttribute('data-key')).toBe('e1');
    expect(scrolled).toHaveBeenLastCalledWith({ block: 'nearest', behavior: 'smooth' });
  });

  it('com movimento reduzido a rolagem é direta', async () => {
    const { fixture, host } = await loaded();
    reduced = true;
    host.items.set([event(0), event(1)]);
    await fixture.whenStable();
    await Promise.resolve();
    expect(scrolled).toHaveBeenLastCalledWith({ block: 'nearest', behavior: 'auto' });
  });

  it('um toque no feed não pula nada: não há o que pular', async () => {
    const { fixture, host, root } = await loaded();
    host.items.set([event(0), event(1)]);
    await fixture.whenStable();
    await Promise.resolve();
    scrolled.mockClear();
    (root.querySelector('dv-feed-list') as HTMLElement).click();
    await Promise.resolve();
    expect(scrolled).not.toHaveBeenCalled();
  });

  describe('a cena do dado', () => {
    const scene = (key: string, over: Partial<RollScene> = {}): RollScene => ({
      key,
      d20: 12,
      d6: null,
      ...over,
    });
    const faces = (root: HTMLElement): string[] =>
      [...root.querySelectorAll<HTMLElement>('dv-dice-overlay .dice__rest-sheet')].map((sheet) =>
        sheet.style.getPropertyValue('--dice-face'),
      );

    it('sem cena, nada aparece, mesmo com uma rolagem no feed', async () => {
      const { fixture, host, root } = await loaded();
      host.items.update((items) => [...items, { ...(event(1) as FeedEvent), d20: 12 }]);
      await fixture.whenStable();
      expect(root.querySelector('dv-dice-overlay')).toBeNull();
      expect(root.textContent).toContain('nota 1');
    });

    it('a cena de um d20 abre sobre a mesa, fora do texto do feed, no quadro da face', async () => {
      const { fixture, host, root } = await loaded();
      host.scene.set(scene('e1'));
      await fixture.whenStable();
      expect(root.querySelectorAll('dv-dice-overlay').length).toBe(1);
      expect(faces(root)).toEqual(['11']); // a folha começa na face 1
      expect(root.querySelector('dv-dice-overlay')?.closest('[data-key]')).toBeNull();
    });

    it('a cena de um 2d6 abre com os dois dados, cada um na sua face', async () => {
      const { fixture, host, root } = await loaded();
      host.scene.set(scene('e1', { d20: null, d6: [5, 3] }));
      await fixture.whenStable();
      expect(faces(root)).toEqual(['4', '2']);
    });

    it('uma rolagem mais nova troca a cena', async () => {
      const { fixture, host, root } = await loaded();
      host.scene.set(scene('e1'));
      await fixture.whenStable();
      host.scene.set(scene('e2', { d20: null, d6: [1, 6] }));
      await fixture.whenStable();
      expect(root.querySelectorAll('dv-dice-overlay').length).toBe(1);
      expect(faces(root)).toEqual(['0', '5']);
    });

    it('avisa qual cena saiu quando ela é dispensada', async () => {
      const { fixture, host, root } = await loaded();
      host.scene.set(scene('e1'));
      await fixture.whenStable();
      root.querySelector<HTMLElement>('dv-dice-overlay')?.click();
      await vi.waitFor(() => expect(host.closed()).toEqual(['e1']));
    });
  });

  it('mostra os pedaços da narração em escrita, fora do leitor de tela', async () => {
    const { fixture, host, root } = await loaded();
    host.draft.set({
      pieces: ['A névoa sobe.', 'O lobo recua.'],
      interrupted: false,
    });
    await fixture.whenStable();
    const text = root.querySelector('[role="log"] p[aria-hidden="true"]');
    expect(text?.textContent).toContain('A névoa sobe.');
    expect(text?.textContent).toContain('O lobo recua.');
    expect(text?.getAttribute('aria-hidden')).toBe('true');
    await vi.waitFor(() => expect(root.textContent).toContain('O mestre está escrevendo…'));
  });

  it('o aviso de escrita não pisca: espera para aparecer e, à vista, fica um mínimo', async () => {
    const { fixture, host, root } = await loaded();
    const draft = { pieces: [], interrupted: false };
    vi.useFakeTimers();
    const after = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      fixture.detectChanges();
      return root.textContent?.includes('está escrevendo');
    };
    host.draft.set(draft);
    await after(0);
    host.draft.set(null);
    expect(await after(1000)).toBe(false); // resposta rápida: nunca apareceu
    host.draft.set(draft);
    await after(0);
    expect(await after(300)).toBe(true);
    host.draft.set(null);
    expect(await after(100)).toBe(true);
    expect(await after(600)).toBe(false);
    vi.useRealTimers();
  });

  it('na narração interrompida, tira o texto parcial e avisa', async () => {
    const { fixture, host, root } = await loaded();
    host.draft.set({ pieces: ['A névoa sobe.'], interrupted: true });
    await fixture.whenStable();
    expect(root.textContent).not.toContain('A névoa sobe.');
    expect(root.textContent).toContain('A narração foi interrompida.');
  });

  it('o que já foi lido enquanto era escrito chega sem a tinta nova', async () => {
    const { fixture, host, root } = await loaded();
    host.loaded.set(true);
    await fixture.whenStable();
    host.still.set(new Set(['e1']));
    host.items.set([event(0), event(1), event(2)]);
    await fixture.whenStable();
    const isNew = (key: string) =>
      root.querySelector(`[data-key="${key}"]`)?.classList.contains('feed__event--new');
    expect(isNew('e1')).toBe(false);
    expect(isNew('e2')).toBe(true);
  });
});
