import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { pendingGate } from './pending-gate';

describe('pendingGate', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup(showAfterMs = 300, minVisibleMs = 600) {
    const active = signal(false);
    const visible = TestBed.runInInjectionContext(() =>
      pendingGate(active, { showAfterMs, minVisibleMs }),
    );
    const flush = (ms = 0): void => {
      TestBed.tick();
      vi.advanceTimersByTime(ms);
    };
    return { active, visible, flush };
  }

  it('uma espera curta não chega a aparecer: nada de lampejo', () => {
    const { active, visible, flush } = setup();
    active.set(true);
    flush(299);
    expect(visible()).toBe(false);
    active.set(false);
    flush(1000);
    expect(visible()).toBe(false);
  });

  it('uma espera longa aparece depois do atraso', () => {
    const { active, visible, flush } = setup();
    active.set(true);
    flush(299);
    expect(visible()).toBe(false);
    flush(2);
    expect(visible()).toBe(true);
  });

  it('depois de aparecer, fica ao menos o mínimo, mesmo que a espera acabe logo', () => {
    const { active, visible, flush } = setup();
    active.set(true);
    flush(300);
    expect(visible()).toBe(true);
    flush(50);
    active.set(false);
    flush(500);
    expect(visible()).toBe(true); // só 550 ms desde que apareceu
    flush(100);
    expect(visible()).toBe(false);
  });

  it('se a espera já passou do mínimo, some no instante em que acaba', () => {
    const { active, visible, flush } = setup();
    active.set(true);
    flush(2000);
    expect(visible()).toBe(true);
    active.set(false);
    flush();
    expect(visible()).toBe(false);
  });

  it('sem mínimo, some no instante em que acaba', () => {
    const { active, visible, flush } = setup(300, 0);
    active.set(true);
    flush(400);
    active.set(false);
    flush();
    expect(visible()).toBe(false);
  });

  it('uma espera nova durante o mínimo mantém o indicador, sem piscar', () => {
    const { active, visible, flush } = setup();
    active.set(true);
    flush(300);
    active.set(false);
    flush(100);
    active.set(true);
    flush(1000);
    expect(visible()).toBe(true);
    active.set(false);
    flush();
    expect(visible()).toBe(false);
  });
});
