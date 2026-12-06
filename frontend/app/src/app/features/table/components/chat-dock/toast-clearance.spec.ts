import { Component, ElementRef, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { publishToastClearance } from './toast-clearance';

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

@Component({ template: '' })
class ChatHost {
  readonly asideOpen = signal(false);

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    Object.defineProperty(element, 'offsetHeight', { value: 320, configurable: true });
    publishToastClearance(element, this.asideOpen);
  }
}

describe('publishToastClearance', () => {
  const read = (name: string): string => document.documentElement.style.getPropertyValue(name);
  const names = ['--dv-chat-height', '--dv-chat-gap', '--dv-toast-end'];

  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', FakeObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    names.forEach((name) => document.documentElement.style.removeProperty(name));
  });

  it('publica a altura da conversa, para o toast subir acima dela', () => {
    const fixture = TestBed.createComponent(ChatHost);
    fixture.detectChanges();
    expect(read('--dv-chat-height')).toBe('320px');
    expect(read('--dv-chat-gap')).toBe('var(--dv-space-2)');
    expect(FakeObserver.last?.observed).toHaveLength(1);
  });

  it('com a barra do anfitrião aberta, o toast cede o canto a ela; fechada, não', () => {
    const fixture = TestBed.createComponent(ChatHost);
    fixture.detectChanges();
    expect(read('--dv-toast-end')).toBe('0px');
    fixture.componentInstance.asideOpen.set(true);
    fixture.detectChanges();
    expect(read('--dv-toast-end')).toBe('calc(var(--dv-host-width) + 2 * var(--dv-space-4))');
    fixture.componentInstance.asideOpen.set(false);
    fixture.detectChanges();
    expect(read('--dv-toast-end')).toBe('0px');
  });

  it('ao destruir, para de observar e limpa as medidas', () => {
    const fixture = TestBed.createComponent(ChatHost);
    fixture.detectChanges();
    fixture.destroy();
    expect(FakeObserver.last?.disconnected).toBe(true);
    names.forEach((name) => expect(read(name)).toBe(''));
  });
});
