import { Component } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { DvTooltip } from './tooltip';

@Component({
  imports: [DvTooltip],
  template: `
    <button class="icon" dvTooltip aria-label="Tirar o efeito 1" type="button">x</button>
    <button class="text" dvTooltip="Explica o botão" type="button">Gravar</button>
    <span class="clip" dvTooltip="Um nome muito comprido" dvTooltipIfClipped>Um nome</span>
  `,
})
class Host {}

function pointer(type: string, pointerType = 'mouse'): Event {
  const event = new Event(type);
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  return event;
}

describe('DvTooltip', () => {
  let fixture: ComponentFixture<Host>;
  const el = (selector: string): HTMLElement =>
    fixture.nativeElement.querySelector(selector) as HTMLElement;
  /** jsdom decide `:focus-visible` pelo histórico de interação; aqui o foco é sempre "de teclado". */
  const keyboardFocus = (selector: string): void => {
    const target = el(selector);
    vi.spyOn(target, 'matches').mockReturnValue(true);
    target.focus();
  };
  const panel = (): HTMLElement | null => document.querySelector('dv-tooltip-panel');

  beforeEach(() => {
    vi.useFakeTimers();
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    vi.useRealTimers();
  });

  it('abre depois de uma espera ao pousar o ponteiro, com o aria-label quando não há texto', () => {
    el('.icon').dispatchEvent(pointer('pointerenter'));
    vi.advanceTimersByTime(100);
    expect(panel()).toBeNull();
    vi.advanceTimersByTime(500);
    expect(panel()?.textContent).toContain('Tirar o efeito 1');
    expect(panel()?.getAttribute('role')).toBe('tooltip');
  });

  it('repetindo o nome do elemento, não vira aria-describedby; com outro texto, vira', () => {
    el('.icon').dispatchEvent(pointer('pointerenter'));
    vi.advanceTimersByTime(600);
    expect(el('.icon').getAttribute('aria-describedby')).toBeNull();
    el('.icon').dispatchEvent(pointer('pointerleave'));
    vi.advanceTimersByTime(200);
    el('.text').dispatchEvent(pointer('pointerenter'));
    vi.advanceTimersByTime(600);
    expect(el('.text').getAttribute('aria-describedby')).toBe(panel()?.id);
  });

  it('não abre no toque', () => {
    el('.icon').dispatchEvent(pointer('pointerenter', 'touch'));
    vi.advanceTimersByTime(1000);
    expect(panel()).toBeNull();
  });

  it('abre na hora com o foco e fecha ao perder o foco', () => {
    keyboardFocus('.icon');
    expect(panel()).not.toBeNull();
    el('.icon').blur();
    expect(panel()).toBeNull();
  });

  it('Esc fecha o balão', () => {
    keyboardFocus('.icon');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panel()).toBeNull();
  });

  it('continua aberto sobre o próprio balão e fecha ao sair de ambos', () => {
    el('.icon').dispatchEvent(pointer('pointerenter'));
    vi.advanceTimersByTime(600);
    el('.icon').dispatchEvent(pointer('pointerleave'));
    vi.advanceTimersByTime(50);
    panel()?.parentElement?.dispatchEvent(new Event('pointerenter'));
    vi.advanceTimersByTime(500);
    expect(panel()).not.toBeNull();
    panel()?.parentElement?.dispatchEvent(new Event('pointerleave'));
    vi.advanceTimersByTime(200);
    expect(panel()).toBeNull();
  });

  it('com dvTooltipIfClipped não abre se o texto cabe', () => {
    const clip = el('.clip');
    clip.dispatchEvent(pointer('pointerenter'));
    vi.advanceTimersByTime(600);
    expect(panel()).toBeNull();
  });

  it('com dvTooltipIfClipped abre, com o texto inteiro, se o texto está cortado', () => {
    const clip = el('.clip');
    Object.defineProperty(clip, 'scrollWidth', { value: 100, configurable: true });
    Object.defineProperty(clip, 'clientWidth', { value: 50, configurable: true });
    clip.dispatchEvent(pointer('pointerenter'));
    vi.advanceTimersByTime(600);
    expect(panel()?.textContent).toContain('Um nome muito comprido');
  });

  it('rolar a página fecha o balão e ele abre de novo depois', () => {
    const text = el('.text');
    text.dispatchEvent(pointer('pointerenter'));
    vi.advanceTimersByTime(600);
    expect(panel()).not.toBeNull();
    document.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(100);
    expect(panel()).toBeNull();
    expect(text.getAttribute('aria-describedby')).toBeNull();
    text.dispatchEvent(pointer('pointerleave'));
    vi.advanceTimersByTime(200);
    text.dispatchEvent(pointer('pointerenter'));
    vi.advanceTimersByTime(600);
    expect(panel()).not.toBeNull();
  });

  it('clicar no elemento fecha o balão', () => {
    el('.icon').dispatchEvent(pointer('pointerenter'));
    vi.advanceTimersByTime(600);
    el('.icon').dispatchEvent(pointer('pointerdown'));
    expect(panel()).toBeNull();
  });

  it('preserva o aria-describedby que o elemento já tinha', () => {
    const text = el('.text');
    text.setAttribute('aria-describedby', 'dica');
    text.dispatchEvent(pointer('pointerenter'));
    vi.advanceTimersByTime(600);
    expect(text.getAttribute('aria-describedby')).toMatch(/^dica dv-tooltip-\d+$/);
    text.dispatchEvent(pointer('pointerleave'));
    vi.advanceTimersByTime(200);
    expect(text.getAttribute('aria-describedby')).toBe('dica');
  });

  it('sumir o elemento fecha o balão', () => {
    keyboardFocus('.icon');
    fixture.destroy();
    expect(panel()).toBeNull();
  });
});
