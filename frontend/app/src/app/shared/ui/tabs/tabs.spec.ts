import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DvTabs, type TabItem } from './tabs';

@Component({
  imports: [DvTabs],
  template: `
    <dv-tabs label="Mesas por situação" [tabs]="tabs()" [(value)]="value">
      <p class="content">Conteúdo de {{ value() }}</p>
    </dv-tabs>
  `,
})
class Host {
  readonly value = signal('live');
  readonly tabs = signal<TabItem[]>([
    { id: 'live', label: 'Em jogo', count: 2 },
    { id: 'ended', label: 'Encerradas', count: 0 },
    { id: 'archived', label: 'Arquivadas' },
  ]);
}

describe('DvTabs', () => {
  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const tabs = () => Array.from(el.querySelectorAll<HTMLButtonElement>('[role=tab]'));
    const key = async (index: number, name: string) => {
      tabs()[index]?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
      await fixture.whenStable();
    };
    return { fixture, el, tabs, key, host: fixture.componentInstance };
  }

  it('é uma lista de tabs com nome, uma por item, e a contagem quando há', async () => {
    const { el, tabs } = await render();
    expect(el.querySelector('[role=tablist]')?.getAttribute('aria-label')).toBe(
      'Mesas por situação',
    );
    expect(tabs().map((t) => t.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Em jogo 2',
      'Encerradas 0',
      'Arquivadas',
    ]);
    expect(tabs().every((t) => t.type === 'button')).toBe(true);
  });

  it('só a tab escolhida está selecionada e entra na ordem do Tab (as outras, só pelas setas)', async () => {
    const { tabs } = await render();
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect(tabs().map((t) => t.tabIndex)).toEqual([0, -1, -1]);
  });

  it('o painel é o conteúdo projetado, ligado à tab escolhida nos dois sentidos', async () => {
    const { el, tabs } = await render();
    const panel = el.querySelector('[role=tabpanel]') as HTMLElement;
    expect(panel.querySelector('.content')?.textContent).toBe('Conteúdo de live');
    expect(tabs()[0]?.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs()[0]?.id);
  });

  it('clicar numa tab a escolhe, e o pai fica sabendo', async () => {
    const { fixture, tabs, host, el } = await render();
    tabs()[1]?.click();
    await fixture.whenStable();
    expect(host.value()).toBe('ended');
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
    expect(el.querySelector('[role=tabpanel]')?.getAttribute('aria-labelledby')).toBe(
      tabs()[1]?.id,
    );
  });

  it('as setas movem a escolha e o foco, com a volta nas pontas', async () => {
    const { tabs, key, host } = await render();
    await key(0, 'ArrowRight');
    expect(host.value()).toBe('ended');
    expect(document.activeElement).toBe(tabs()[1]);
    await key(1, 'ArrowLeft');
    await key(0, 'ArrowLeft');
    expect(host.value()).toBe('archived');
    expect(document.activeElement).toBe(tabs()[2]);
    await key(2, 'ArrowRight');
    expect(host.value()).toBe('live');
  });

  it('Home e End vão à primeira e à última', async () => {
    const { key, host } = await render();
    await key(0, 'End');
    expect(host.value()).toBe('archived');
    await key(2, 'Home');
    expect(host.value()).toBe('live');
  });

  it('outra tecla não muda nada', async () => {
    const { key, host } = await render();
    await key(0, 'a');
    expect(host.value()).toBe('live');
  });

  it('a contagem acompanha o pai', async () => {
    const { fixture, tabs, host } = await render();
    host.tabs.set([
      { id: 'live', label: 'Em jogo', count: 5 },
      { id: 'ended', label: 'Encerradas', count: 1 },
      { id: 'archived', label: 'Arquivadas' },
    ]);
    await fixture.whenStable();
    expect(tabs()[0]?.textContent).toContain('5');
  });

  it('duas listas de tabs na mesma tela não dividem ids', async () => {
    const first = TestBed.createComponent(Host);
    const second = TestBed.createComponent(Host);
    await first.whenStable();
    await second.whenStable();
    const ids = [first, second].flatMap((f) =>
      Array.from((f.nativeElement as HTMLElement).querySelectorAll('[id]')).map((e) => e.id),
    );
    expect(new Set(ids).size).toBe(ids.length);
  });
});
