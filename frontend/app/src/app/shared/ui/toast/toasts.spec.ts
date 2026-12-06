import { TestBed } from '@angular/core/testing';
import { Toasts, toastDuration, type ToastCloseReason } from './toasts';

describe('Toasts', () => {
  let toasts: Toasts;

  beforeEach(() => {
    vi.useFakeTimers();
    toasts = TestBed.inject(Toasts);
  });

  afterEach(() => vi.useRealTimers());

  it('mostra o toast e o fecha sozinho depois de pelo menos 5 s', () => {
    const closed: ToastCloseReason[] = [];
    toasts.show({ message: 'Feito.', onClose: (reason) => closed.push(reason) });
    expect(toasts.items()).toHaveLength(1);
    vi.advanceTimersByTime(4900);
    expect(toasts.items()).toHaveLength(1);
    vi.advanceTimersByTime(200);
    expect(toasts.items()).toHaveLength(0);
    expect(closed).toEqual(['expired']);
  });

  it('com Desfazer fica pelo menos 8 s: dá tempo de ler e de usar a ação', () => {
    toasts.show({ message: 'Esquecida.', action: { label: 'Desfazer', run: () => undefined } });
    vi.advanceTimersByTime(7900);
    expect(toasts.items()).toHaveLength(1);
    vi.advanceTimersByTime(200);
    expect(toasts.items()).toHaveLength(0);
  });

  it('uma frase longa fica mais tempo', () => {
    expect(toastDuration('x'.repeat(200), false)).toBeGreaterThan(toastDuration('curta', false));
    expect(toastDuration('curta', false)).toBe(5000);
    expect(toastDuration('curta', true)).toBe(8000);
    expect(toastDuration('x'.repeat(200), true)).toBeGreaterThan(toastDuration('curta', true));
  });

  it('pausa com o ponteiro ou o foco e volta a correr ao sair, com pelo menos 3 s', () => {
    const id = toasts.show({ message: 'Feito.' });
    vi.advanceTimersByTime(4000);
    toasts.hold(id);
    vi.advanceTimersByTime(60_000);
    expect(toasts.items()).toHaveLength(1);
    toasts.release(id);
    vi.advanceTimersByTime(2900);
    expect(toasts.items()).toHaveLength(1);
    vi.advanceTimersByTime(200);
    expect(toasts.items()).toHaveLength(0);
  });

  it('usar a ação roda e fecha com "action"; dispensar fecha com "dismissed"', () => {
    const closed: ToastCloseReason[] = [];
    const run = vi.fn();
    const id = toasts.show({
      message: 'Esquecida.',
      action: { label: 'Desfazer', run },
      onClose: (reason) => closed.push(reason),
    });
    toasts.runAction(id);
    expect(run).toHaveBeenCalledOnce();
    expect(closed).toEqual(['action']);
    const other = toasts.show({ message: 'Outra.', onClose: (reason) => closed.push(reason) });
    toasts.close(other, 'dismissed');
    expect(closed).toEqual(['action', 'dismissed']);
  });

  it('há um toast por vez: o novo toma o lugar do anterior e avisa quem o abriu com "replaced"', () => {
    const closed: ToastCloseReason[] = [];
    toasts.show({ message: 'Um.', onClose: (reason) => closed.push(reason) });
    toasts.show({ message: 'Dois.' });
    expect(toasts.items().map((item) => item.message)).toEqual(['Dois.']);
    expect(closed).toEqual(['replaced']);
  });

  it('várias ações seguidas deixam só o último toast, que conta o tempo inteiro', () => {
    for (const message of ['1', '2', '3', '4', '5']) {
      toasts.show({ message });
      vi.advanceTimersByTime(1000);
    }
    expect(toasts.items().map((item) => item.message)).toEqual(['5']);
    vi.advanceTimersByTime(3900);
    expect(toasts.items()).toHaveLength(1);
    vi.advanceTimersByTime(200);
    expect(toasts.items()).toHaveLength(0);
  });

  it('fechar duas vezes não avisa duas vezes', () => {
    const onClose = vi.fn();
    const id = toasts.show({ message: 'x', onClose });
    toasts.close(id, 'dismissed');
    toasts.close(id, 'expired');
    expect(onClose).toHaveBeenCalledOnce();
  });
});
