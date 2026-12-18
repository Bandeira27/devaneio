import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DvMidir, type MidirVariant } from './midir';

@Component({
  imports: [DvMidir],
  template: `<dv-midir [variant]="variant()" [label]="label()" />`,
})
class Host {
  readonly variant = signal<MidirVariant>('illustration');
  readonly label = signal<string | null>(null);
}

describe('DvMidir', () => {
  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    return { fixture, root, el: root.querySelector('dv-midir') as HTMLElement };
  }

  it('sem nome é decoração: escondida do leitor de tela e sem foco', async () => {
    const { el } = await render();
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(el.getAttribute('role')).toBeNull();
    expect(el.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(el.querySelector('svg')?.getAttribute('focusable')).toBe('false');
  });

  it('com nome vira uma imagem, e o nome é o que se lê', async () => {
    const { fixture, el } = await render();
    fixture.componentInstance.label.set('Midir, o mascote do Devaneio');
    await fixture.whenStable();
    expect(el.getAttribute('role')).toBe('img');
    expect(el.getAttribute('aria-label')).toBe('Midir, o mascote do Devaneio');
    expect(el.getAttribute('aria-hidden')).toBeNull();
  });

  it('a ilustração tem o medalhão e as estrelas; o ícone tem só o disco', async () => {
    const { fixture, el } = await render();
    expect(el.classList.contains('midir--illustration')).toBe(true);
    expect(el.querySelector('.medallion')).not.toBeNull();
    expect(el.querySelector('.disc')).toBeNull();
    fixture.componentInstance.variant.set('icon');
    await fixture.whenStable();
    expect(el.classList.contains('midir--icon')).toBe(true);
    expect(el.querySelector('.medallion')).toBeNull();
    expect(el.querySelector('.disc')).not.toBeNull();
  });

  it('a figura é a mesma nas duas formas, em escala própria', async () => {
    const { fixture, el } = await render();
    const body = (): string => el.querySelector('svg > g:last-of-type')?.innerHTML ?? '';
    const scale = (): string =>
      el.querySelector('svg > g:last-of-type')?.getAttribute('transform') ?? '';
    const illustration = body();
    const illustrationScale = scale();
    fixture.componentInstance.variant.set('icon');
    await fixture.whenStable();
    expect(body()).toBe(illustration);
    expect(scale()).not.toBe(illustrationScale);
  });

  it('só usa tokens: nenhuma cor literal no desenho', async () => {
    const { el } = await render();
    expect(el.innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|oklch\(/);
    expect(el.innerHTML).toContain('var(--dv-');
  });
});
