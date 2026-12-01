import { TestBed } from '@angular/core/testing';
import { Toasts, toastDuration, type ToastCloseReason } from './toasts';

describe('Toasts', () => {
  let toasts: Toasts;

  beforeEach(() => {
    vi.useFakeTimers();
    toasts = TestBed.inject(Toasts);
  });

  afterEach(() => vi.useRealTimers());

  it('mostra o toast e o fecha sozinho depois de pelo menos 8 s', () => {
    const closed: ToastCloseReason[] = [];
    toasts.show({ message: 'Feito.', onClose: (reason) => closed.push(reason) });
    expect(toasts.items()).toHaveLength(1);
    vi.advanceTimersByTime(7900);
    expect(toasts.items()).toHaveLength(1);
    vi.advanceTimersByTime(200);
    expect(toasts.items()).toHaveLength(0);
    expect(closed).toEqual(['expired']);
  });

  it('uma frase longa fica mais tempo', () => {
    expect(toastDuration('x'.repeat(200))).toBeGreaterThan(toastDuration('curta'));
    expect(toastDuration('curta')).toBe(8000);
  });

  it('pausa com o ponteiro ou o foco e volta a correr ao sair, com pelo menos 3 s', () => {
    const id = toasts.show({ message: 'Feito.' });
    vi.advanceTimersByTime(7000);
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

  it('a mesma chave troca o toast e avisa o antigo com "replaced"', () => {
    const closed: ToastCloseReason[] = [];
    toasts.show({ message: 'Um.', key: 'a', onClose: (reason) => closed.push(reason) });
    toasts.show({ message: 'Dois.', key: 'a' });
    expect(toasts.items().map((item) => item.message)).toEqual(['Dois.']);
    expect(closed).toEqual(['replaced']);
  });

  it('no máximo 3 à vista: o mais antigo cede o lugar', () => {
    for (const message of ['1', '2', '3', '4']) {
      toasts.show({ message });
    }
    expect(toasts.items().map((item) => item.message)).toEqual(['2', '3', '4']);
  });

  it('fechar duas vezes não avisa duas vezes', () => {
    const onClose = vi.fn();
    const id = toasts.show({ message: 'x', onClose });
    toasts.close(id, 'dismissed');
    toasts.close(id, 'expired');
    expect(onClose).toHaveBeenCalledOnce();
  });
});
