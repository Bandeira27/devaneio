import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { DvToastRegion } from './toast-region';
import { Toasts } from './toasts';
import { allByRole, byRole } from '../../../testing/query';

describe('DvToastRegion', () => {
  let fixture: ComponentFixture<DvToastRegion>;
  let toasts: Toasts;
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const settle = async (): Promise<void> => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(DvToastRegion);
    toasts = TestBed.inject(Toasts);
    fixture.detectChanges();
  });

  afterEach(() => {
    for (const item of toasts.items()) {
      toasts.close(item.id, 'dismissed');
    }
  });

  it('é uma região de status com nome, e mostra o texto do toast', async () => {
    toasts.show({ message: 'Mesa esquecida.' });
    await settle();
    const region = root().querySelector('[role="status"]');
    expect(region?.getAttribute('aria-label')).toBe('Avisos rápidos');
    expect(region?.textContent).toContain('Mesa esquecida.');
  });

  it('ações em sequência deixam um toast só na tela, o último', async () => {
    for (const message of ['Um.', 'Dois.', 'Três.']) {
      toasts.show({ message });
      await settle();
    }
    expect(root().querySelectorAll('[data-toast-id]')).toHaveLength(1);
    expect(root().querySelector('[data-toast-id]')?.textContent).toContain('Três.');
  });

  it('a ação roda ao clicar e o toast some', async () => {
    const run = vi.fn();
    toasts.show({ message: 'Esquecida.', action: { label: 'Desfazer', run } });
    await settle();
    byRole(root(), 'button', 'Desfazer')?.click();
    await settle();
    expect(run).toHaveBeenCalledOnce();
    expect(toasts.items()).toHaveLength(0);
  });

  it('o botão de dispensar tem nome e fecha o toast; Esc também', async () => {
    toasts.show({ message: 'Um.' });
    await settle();
    const close = byRole(root(), 'button', 'Dispensar o aviso rápido');
    expect(close).not.toBeNull();
    close?.click();
    await settle();
    expect(toasts.items()).toHaveLength(0);
    toasts.show({ message: 'Dois.' });
    await settle();
    root()
      .querySelector('[data-toast-id]')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(toasts.items()).toHaveLength(0);
  });

  it('com focus, leva o foco à ação ao aparecer', async () => {
    toasts.show({
      message: 'Esquecida.',
      action: { label: 'Desfazer', run: () => undefined },
      focus: true,
    });
    await settle();
    await settle();
    expect(document.activeElement?.classList.contains('toast__action')).toBe(true);
  });

  it('o foco levado ao toast não prende o tempo: ele expira sozinho', async () => {
    const heading = document.createElement('h1');
    document.body.append(heading);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      toasts.show({
        message: 'x',
        action: { label: 'Desfazer', run: () => undefined },
        focus: true,
      });
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(9000);
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(0);
      expect(toasts.items()).toHaveLength(0);
    } finally {
      vi.useRealTimers();
      heading.remove();
    }
  });

  it('o ponteiro que sai não solta o tempo se o foco de teclado ainda está no toast', async () => {
    const id = toasts.show({ message: 'x', action: { label: 'Desfazer', run: () => undefined } });
    await settle();
    const toast = root().querySelector('[data-toast-id]') as HTMLElement;
    const hold = vi.spyOn(toasts, 'hold');
    const release = vi.spyOn(toasts, 'release');
    toast.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    toast.dispatchEvent(new Event('pointerenter'));
    toast.dispatchEvent(new Event('pointerleave'));
    expect(hold).toHaveBeenCalledWith(id);
    expect(release).not.toHaveBeenCalled();
    toast.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(release).toHaveBeenCalledWith(id);
  });

  it('sem ação não há botão de ação, só o de dispensar', async () => {
    toasts.show({ message: 'Feito.' });
    await settle();
    expect(byRole(root(), 'button', 'Desfazer')).toBeNull();
    expect(allByRole(root(), 'button')).toHaveLength(1);
  });
});
