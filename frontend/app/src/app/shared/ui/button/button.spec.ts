import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DvButton } from './button';

@Component({
  imports: [DvButton],
  template: `
    <button dvButton type="button">Discreto</button>
    <button dvButton="primary" type="submit">Principal</button>
    <a dvButton="primary" href="#/x">Link</a>
  `,
})
class Host {}

@Component({
  imports: [DvButton],
  template: `<button
    dvButton
    type="button"
    [dvBlocked]="blocked()"
    [dvLoading]="loading()"
    (click)="clicks = clicks + 1"
  >
    Ir
  </button>`,
})
class StatesHost {
  readonly blocked = signal(false);
  readonly loading = signal(false);
  clicks = 0;
}

describe('DvButton', () => {
  it('põe a classe base e a variante no botão e no link nativos', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const [ghost, primary, link] = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('[dvbutton]'),
    );
    expect(ghost?.classList.contains('dv-button')).toBe(true);
    expect(ghost?.classList.contains('dv-button--primary')).toBe(false);
    expect(primary?.classList.contains('dv-button--primary')).toBe(true);
    expect(link?.classList.contains('dv-button--primary')).toBe(true);
    expect(primary?.getAttribute('type')).toBe('submit');
    expect(link?.tagName).toBe('A');
  });

  describe('estados', () => {
    async function render() {
      const fixture = TestBed.createComponent(StatesHost);
      await fixture.whenStable();
      const button = (fixture.nativeElement as HTMLElement).querySelector(
        'button',
      ) as HTMLButtonElement;
      return { fixture, button, host: fixture.componentInstance };
    }

    it('livre: sem aria-disabled nem aria-busy, e o clique passa', async () => {
      const { button, host } = await render();
      expect(button.hasAttribute('aria-disabled')).toBe(false);
      expect(button.hasAttribute('aria-busy')).toBe(false);
      button.click();
      expect(host.clicks).toBe(1);
    });

    it('bloqueado: aria-disabled, continua focável e o clique não passa', async () => {
      const { fixture, button, host } = await render();
      host.blocked.set(true);
      await fixture.whenStable();
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.disabled).toBe(false); // continua no foco, para o motivo poder ser lido
      button.click();
      expect(host.clicks).toBe(0);
    });

    describe('em envio', () => {
      afterEach(() => vi.useRealTimers());

      it('bloqueia na hora (aria-busy, aria-disabled, sem clique), mas o ponto só aparece depois de 300 ms', async () => {
        const { fixture, button, host } = await render();
        vi.useFakeTimers(); // depois de montar: o `whenStable` do render não roda com o relógio falso
        host.loading.set(true);
        fixture.detectChanges();
        expect(button.getAttribute('aria-busy')).toBe('true');
        expect(button.getAttribute('aria-disabled')).toBe('true');
        button.click();
        expect(host.clicks).toBe(0); // o duplo envio é barrado mesmo antes de o ponto aparecer
        expect(button.classList.contains('dv-button--loading')).toBe(false);
        vi.advanceTimersByTime(301);
        fixture.detectChanges();
        expect(button.classList.contains('dv-button--loading')).toBe(true);
      });

      it('uma ação rápida não pisca o ponto', async () => {
        const { fixture, button, host } = await render();
        vi.useFakeTimers(); // depois de montar: o `whenStable` do render não roda com o relógio falso
        host.loading.set(true);
        fixture.detectChanges();
        vi.advanceTimersByTime(100);
        host.loading.set(false);
        fixture.detectChanges();
        vi.advanceTimersByTime(2000);
        fixture.detectChanges();
        expect(button.classList.contains('dv-button--loading')).toBe(false);
      });

      it('o ponto fica ao menos 600 ms depois de aparecer, e o botão já volta a responder', async () => {
        const { fixture, button, host } = await render();
        vi.useFakeTimers(); // depois de montar: o `whenStable` do render não roda com o relógio falso
        host.loading.set(true);
        fixture.detectChanges();
        vi.advanceTimersByTime(350);
        fixture.detectChanges();
        host.loading.set(false);
        fixture.detectChanges();
        expect(button.hasAttribute('aria-busy')).toBe(false);
        expect(button.classList.contains('dv-button--loading')).toBe(true);
        vi.advanceTimersByTime(601);
        fixture.detectChanges();
        expect(button.classList.contains('dv-button--loading')).toBe(false);
      });
    });
  });
});
