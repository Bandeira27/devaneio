import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DvBrand, type BrandSize } from './brand';

@Component({ imports: [DvBrand], template: `<dv-brand [size]="size()" />` })
class Host {
  readonly size = signal<BrandSize>('md');
}

@Component({ imports: [DvBrand], template: `<dv-brand compact />` })
class CompactHost {}

describe('DvBrand', () => {
  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    return {
      fixture,
      el: (fixture.nativeElement as HTMLElement).querySelector('dv-brand') as HTMLElement,
    };
  }

  it('o nome é o que se lê; o ícone da Midir é decoração escondida do leitor de tela', async () => {
    const { el } = await render();
    expect(el.querySelector('.word')?.textContent).toBe('Devaneio');
    expect(el.querySelector('dv-midir')?.getAttribute('aria-hidden')).toBe('true');
    expect(el.querySelector('dv-midir')?.classList.contains('midir--icon')).toBe(true);
  });

  it('o tamanho vira classe e muda com a entrada', async () => {
    const { fixture, el } = await render();
    expect(el.classList.contains('brand--md')).toBe(true);
    fixture.componentInstance.size.set('lg');
    await fixture.whenStable();
    expect(el.classList.contains('brand--lg')).toBe(true);
  });

  it('compacta: só o ícone à vista, e o nome segue no texto', async () => {
    const { el } = await render();
    expect(el.classList.contains('brand--compact')).toBe(false);
    const compact = TestBed.createComponent(CompactHost);
    await compact.whenStable();
    const brand = (compact.nativeElement as HTMLElement).querySelector('dv-brand') as HTMLElement;
    expect(brand.classList.contains('brand--compact')).toBe(true);
    expect(brand.querySelector('.word')?.textContent).toBe('Devaneio');
  });
});
