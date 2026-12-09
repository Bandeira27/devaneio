import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DICE_LEAVE_MS, DICE_SHOW_MS, DvDiceOverlay } from './dice-overlay';

@Component({
  imports: [DvDiceOverlay],
  template: `
    @if (open()) {
      <dv-dice-overlay [face]="face()" [faces]="faces()" (closed)="closed.set(closed() + 1)" />
    }
  `,
})
class Host {
  readonly open = signal(true);
  readonly face = signal<number | null>(17);
  readonly faces = signal<readonly [number, number] | null>(null);
  readonly closed = signal(0);
}

describe('DvDiceOverlay', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());

  async function render() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return { fixture, host: fixture.componentInstance, root };
  }

  it('é decoração no topo da página, escondida do leitor de tela, e encena a cena animada', async () => {
    const { root } = await render();
    const overlay = root.querySelector('dv-dice-overlay');
    expect(overlay?.getAttribute('popover')).toBe('manual');
    expect(overlay?.getAttribute('aria-hidden')).toBe('true');
    expect(overlay?.querySelector('dv-dice-scene')?.classList).toContain('dice--animated');
  });

  it('passa o d20 ou os dois d6 para a cena', async () => {
    const { fixture, host, root } = await render();
    expect(root.querySelectorAll('.dice__rest-sheet').length).toBe(1);
    host.face.set(null);
    host.faces.set([4, 2]);
    fixture.detectChanges();
    expect(root.querySelectorAll('.dice__rest-sheet').length).toBe(2);
  });

  it('some sozinha depois da rolagem e da pausa para ver o resultado, e avisa que fechou', async () => {
    const { fixture, host, root } = await render();
    const overlay = root.querySelector('dv-dice-overlay');
    await vi.advanceTimersByTimeAsync(DICE_SHOW_MS - 1);
    expect(host.closed()).toBe(0);
    expect(overlay?.classList).not.toContain('dv-leave');
    await vi.advanceTimersByTimeAsync(1);
    fixture.detectChanges();
    expect(overlay?.classList).toContain('dv-leave');
    await vi.advanceTimersByTimeAsync(DICE_LEAVE_MS);
    expect(host.closed()).toBe(1);
  });

  it('um toque em qualquer ponto a dispensa na hora, e só avisa uma vez', async () => {
    const { fixture, host, root } = await render();
    root.querySelector<HTMLElement>('dv-dice-overlay')?.click();
    fixture.detectChanges();
    expect(root.querySelector('dv-dice-overlay')?.classList).toContain('dv-leave');
    await vi.advanceTimersByTimeAsync(DICE_LEAVE_MS);
    expect(host.closed()).toBe(1);
    await vi.advanceTimersByTimeAsync(DICE_SHOW_MS);
    expect(host.closed()).toBe(1);
  });

  it('Esc a dispensa', async () => {
    const { fixture, host } = await render();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(DICE_LEAVE_MS);
    expect(host.closed()).toBe(1);
  });

  it('removida antes da hora, não avisa nada depois', async () => {
    const { fixture, host } = await render();
    host.open.set(false);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(DICE_SHOW_MS + DICE_LEAVE_MS);
    expect(host.closed()).toBe(0);
  });
});
