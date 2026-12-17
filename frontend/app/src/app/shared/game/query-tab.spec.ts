import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { TableTab } from './table-status';
import { queryTab } from './query-tab';

@Component({ template: '' })
class Page {
  readonly allowed = signal<TableTab[]>(['live', 'ended']);
  readonly fallback = signal<TableTab>('live');
  readonly tab = queryTab(this.allowed, this.fallback);
}

async function open(url: string) {
  TestBed.configureTestingModule({
    providers: [provideRouter([{ path: 'mesas', component: Page }])],
  });
  const harness = await RouterTestingHarness.create();
  const page = await harness.navigateByUrl(url, Page);
  return { harness, page, router: TestBed.inject(Router) };
}

describe('queryTab', () => {
  it('sem nada na URL vale a tab de partida', async () => {
    const { page } = await open('/mesas');
    expect(page.tab.value()).toBe('live');
    page.fallback.set('ended');
    expect(page.tab.value()).toBe('ended');
  });

  it('lê a tab de ?aba=', async () => {
    const { page } = await open('/mesas?aba=encerradas');
    expect(page.tab.value()).toBe('ended');
  });

  it('uma tab que não existe cai na de partida', async () => {
    const { page } = await open('/mesas?aba=nada');
    expect(page.tab.value()).toBe('live');
  });

  it('uma tab que esta tela não tem cai na de partida', async () => {
    const { page } = await open('/mesas?aba=arquivadas'); // só em jogo e encerradas são permitidas aqui
    expect(page.tab.value()).toBe('live');
  });

  it('escolher uma tab põe o nome dela na URL, sem perder o resto da busca', async () => {
    const { harness, page, router } = await open('/mesas?outra=1');
    page.tab.set('ended');
    await harness.fixture.whenStable();
    expect(router.url).toBe('/mesas?outra=1&aba=encerradas');
    expect(page.tab.value()).toBe('ended');
  });
});
