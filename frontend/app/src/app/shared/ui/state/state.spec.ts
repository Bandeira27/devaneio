import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DvState, type StateKind } from './state';

@Component({
  imports: [DvState],
  template: `<dv-state [kind]="kind()"
    >Nada por aqui.<button dvStateAction type="button">Tentar de novo</button></dv-state
  >`,
})
class Host {
  readonly kind = signal<StateKind>('empty');
}

@Component({ imports: [DvState], template: `<dv-state kind="loading" cover>Abrindo…</dv-state>` })
class CoverHost {}

@Component({ imports: [DvState], template: `<dv-state kind="error" cover>Não abriu.</dv-state>` })
class ErrorCoverHost {}

@Component({
  imports: [DvState],
  template: `<dv-state chest
    >Nenhuma regra.
    <p dvStateHint>Uma regra reage sozinha.</p>
    <button dvStateAction type="button">Criar</button></dv-state
  >`,
})
class ChestHost {}

describe('DvState', () => {
  it('com `chest`, o vazio é o baú (só enfeite), com a mensagem, a explicação e a ação', async () => {
    const fixture = TestBed.createComponent(ChestHost);
    await fixture.whenStable();
    const el = (fixture.nativeElement as HTMLElement).querySelector('dv-state') as HTMLElement;
    expect(el.querySelector('img')?.getAttribute('src')).toBe('sprites/bau.png');
    expect(el.querySelector('img')?.getAttribute('alt')).toBe('');
    expect(el.querySelector('dv-icon')).toBeNull();
    expect(el.textContent).toContain('Nenhuma regra.');
    expect(el.querySelector('[dvStateHint]')?.textContent).toBe('Uma regra reage sozinha.');
    expect(el.querySelector('[dvStateAction]')?.textContent).toBe('Criar');
  });

  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = (fixture.nativeElement as HTMLElement).querySelector('dv-state') as HTMLElement;
    return { fixture, el, host: fixture.componentInstance };
  }

  it.each([
    ['empty', null],
    ['loading', 'status'],
    ['error', 'alert'],
    ['unavailable', 'status'],
  ] as const)('%s tem o papel certo para o leitor de tela', async (kind, role) => {
    const { fixture, el, host } = await render();
    host.kind.set(kind);
    await fixture.whenStable();
    expect(el.getAttribute('role')).toBe(role);
  });

  it('carregando mostra os pontos (sem ícone) e é um status; os outros mostram um ícone', async () => {
    const { fixture, el, host } = await render();
    expect(el.querySelector('dv-icon')).not.toBeNull();
    host.kind.set('loading');
    await fixture.whenStable();
    expect(el.getAttribute('role')).toBe('status');
    expect(el.hasAttribute('aria-busy')).toBe(false); // um status que nunca vira "não ocupado" não seria anunciado
    expect(el.querySelector('.pending')).not.toBeNull();
    expect(el.querySelector('dv-icon')).toBeNull();
  });

  describe('espera antes de aparecer', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('carregando fica fora de vista por 300 ms, e só então aparece: dado que chega logo não pisca', () => {
      const fixture = TestBed.createComponent(Host);
      const el = (fixture.nativeElement as HTMLElement).querySelector('dv-state') as HTMLElement;
      fixture.componentInstance.kind.set('loading');
      fixture.detectChanges();
      expect(el.classList.contains('state--waiting')).toBe(true);
      vi.advanceTimersByTime(301);
      fixture.detectChanges();
      expect(el.classList.contains('state--waiting')).toBe(false);
    });

    it('se a espera acaba antes, nunca aparece e não deixa mínimo (o conteúdo entra assim que chega)', () => {
      const fixture = TestBed.createComponent(Host);
      const el = (fixture.nativeElement as HTMLElement).querySelector('dv-state') as HTMLElement;
      fixture.componentInstance.kind.set('loading');
      fixture.detectChanges();
      vi.advanceTimersByTime(100);
      fixture.componentInstance.kind.set('empty');
      fixture.detectChanges();
      vi.advanceTimersByTime(1000);
      fixture.detectChanges();
      expect(el.classList.contains('state--waiting')).toBe(false); // vazio nunca espera
    });

    it('na espera continua na árvore de acessibilidade: some só da vista, e o leitor de tela já o anuncia', () => {
      const fixture = TestBed.createComponent(Host);
      const el = (fixture.nativeElement as HTMLElement).querySelector('dv-state') as HTMLElement;
      fixture.componentInstance.kind.set('loading');
      fixture.detectChanges();
      expect(el.classList.contains('state--waiting')).toBe(true);
      expect(el.getAttribute('role')).toBe('status');
      expect(el.hasAttribute('hidden')).toBe(false);
      expect(el.hasAttribute('aria-hidden')).toBe(false);
      const style = getComputedStyle(el);
      expect(style.visibility).not.toBe('hidden');
      expect(style.display).not.toBe('none');
      expect(el.querySelector('.message')?.textContent).toContain('Nada por aqui.');
    });

    it('vazio, erro e indisponível aparecem na hora', () => {
      const fixture = TestBed.createComponent(Host);
      const el = (fixture.nativeElement as HTMLElement).querySelector('dv-state') as HTMLElement;
      for (const kind of ['empty', 'error', 'unavailable'] as const) {
        fixture.componentInstance.kind.set(kind);
        fixture.detectChanges();
        expect(el.classList.contains('state--waiting')).toBe(false);
      }
    });

    it('carregando com `cover` aparece na hora: a abertura de tela não espera os 300 ms dos pontos', () => {
      const fixture = TestBed.createComponent(CoverHost);
      fixture.detectChanges();
      const el = (fixture.nativeElement as HTMLElement).querySelector('dv-state') as HTMLElement;
      expect(el.classList.contains('state--waiting')).toBe(false);
    });
  });

  it('carregando com `cover` é só a chave: sem marca, sem pontos e sem ícone, na forma de abertura de tela', async () => {
    const fixture = TestBed.createComponent(CoverHost);
    await fixture.whenStable();
    const el = (fixture.nativeElement as HTMLElement).querySelector('dv-state') as HTMLElement;
    expect(el.classList.contains('state--cover')).toBe(true);
    const sheet = el.querySelector('.key .key__sheet');
    expect(sheet?.getAttribute('src')).toBe('sprites/chave.png');
    expect(sheet?.getAttribute('alt')).toBe('');
    expect(el.querySelector('.key')?.getAttribute('aria-hidden')).toBe('true');
    expect(el.querySelector('.mark')).toBeNull();
    expect(el.querySelector('.pending')).toBeNull();
    expect(el.querySelector('dv-icon')).toBeNull();
  });

  describe('a chave gira na fase do relógio do documento', () => {
    afterEach(() => {
      Reflect.deleteProperty(Element.prototype, 'getAnimations');
    });

    function stubAnimations(): { startTime: number | null }[] {
      const animations = [{ startTime: null as number | null }];
      Object.defineProperty(Element.prototype, 'getAnimations', {
        configurable: true,
        value: () => animations,
      });
      return animations;
    }

    it('fixa o início da animação em 0, para todas as chaves ficarem no mesmo quadro', async () => {
      const animations = stubAnimations();
      const fixture = TestBed.createComponent(CoverHost);
      await fixture.whenStable();
      expect(animations.map((a) => a.startTime)).toEqual([0]);
    });

    it('sem chave (pontos, ícone), não mexe em animação nenhuma', async () => {
      const animations = stubAnimations();
      const { fixture, host } = await render();
      host.kind.set('loading');
      await fixture.whenStable();
      expect(animations.map((a) => a.startTime)).toEqual([null]);
    });

    it('sem `getAnimations` (navegador antigo, jsdom), a chave só gira sem sincronia', async () => {
      Reflect.deleteProperty(Element.prototype, 'getAnimations');
      const failed = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const fixture = TestBed.createComponent(CoverHost);
      await fixture.whenStable();
      expect((fixture.nativeElement as HTMLElement).querySelector('.key')).not.toBeNull();
      expect(failed).not.toHaveBeenCalled();
      failed.mockRestore();
    });
  });

  it('carregando com `cover` guarda a mensagem só para o leitor de tela: no status, fora da vista', async () => {
    const fixture = TestBed.createComponent(CoverHost);
    await fixture.whenStable();
    const el = (fixture.nativeElement as HTMLElement).querySelector('dv-state') as HTMLElement;
    const message = el.querySelector('.message') as HTMLElement;
    expect(el.getAttribute('role')).toBe('status');
    expect(message.textContent).toContain('Abrindo…');
    expect(message.classList.contains('dv-visually-hidden')).toBe(true);
  });

  it('carregando sem `cover` não tem a chave: continua nos pontos, com a mensagem à vista', async () => {
    const { fixture, el, host } = await render();
    host.kind.set('loading');
    await fixture.whenStable();
    expect(el.querySelector('.key')).toBeNull();
    expect(el.querySelector('.message')?.classList.contains('dv-visually-hidden')).toBe(false);
  });

  it('os outros estados com `cover` mantêm a marca, o ícone e a mensagem à vista', async () => {
    const fixture = TestBed.createComponent(ErrorCoverHost);
    await fixture.whenStable();
    const el = (fixture.nativeElement as HTMLElement).querySelector('dv-state') as HTMLElement;
    expect(el.classList.contains('state--cover')).toBe(true);
    expect(el.querySelector('.mark .word')?.textContent).toBe('Devaneio');
    expect(el.querySelector('.mark dv-ornament')).not.toBeNull();
    expect(el.querySelector('dv-icon')).not.toBeNull();
    expect(el.querySelector('.key')).toBeNull();
    expect(el.querySelector('.message')?.classList.contains('dv-visually-hidden')).toBe(false);
  });

  it('mostra a mensagem e a ação projetada', async () => {
    const { el } = await render();
    expect(el.querySelector('.message')?.textContent).toContain('Nada por aqui.');
    expect(el.querySelector('[dvStateAction]')?.textContent).toBe('Tentar de novo');
  });
});
