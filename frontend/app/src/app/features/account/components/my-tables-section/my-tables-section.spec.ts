import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { MyTable } from '@contract/api_responses';
import { MyTablesSection } from './my-tables-section';

const NOW = Date.now() / 1000;
const table = (n: number, over: Partial<MyTable> = {}): MyTable => ({
  table_id: `t${n}`,
  campaign_id: 'sombra-do-vale',
  title: `Campanha ${n}`,
  role: 'player',
  player_id: `p${n}`,
  player_name: 'Bia',
  phase: 'running',
  ending: null,
  updated_at: NOW,
  ...over,
});

@Component({
  imports: [MyTablesSection],
  template: `<dv-my-tables [tables]="tables()" (opened)="opened.push($event.table_id)" />`,
})
class Host {
  readonly tables = signal<MyTable[]>([]);
  readonly opened: string[] = [];
}

describe('MyTablesSection', () => {
  async function render(tables: MyTable[]) {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: '**', component: Host }])],
    });
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.tables.set(tables);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    return {
      fixture,
      el,
      host: fixture.componentInstance,
      tabs: () =>
        Array.from(el.querySelectorAll('[role=tab]')).map((t) =>
          (t.textContent ?? '').replace(/\s+/g, ' ').trim(),
        ),
      rows: () => Array.from(el.querySelectorAll('dv-record')),
      search: () => el.querySelector<HTMLInputElement>('input[type=search]'),
      type: async (text: string) => {
        const input = el.querySelector<HTMLInputElement>('input[type=search]') as HTMLInputElement;
        input.value = text;
        input.dispatchEvent(new Event('input'));
        await fixture.whenStable();
      },
    };
  }

  it('divide em Em jogo e Encerradas, com contagem, e abre na que tem mesa em jogo', async () => {
    const { tabs, rows, el } = await render([
      table(1),
      table(2, { phase: 'paused' }),
      table(3, { phase: 'ended', ending: 'won' }),
    ]);
    expect(tabs()).toEqual(['Em jogo 2', 'Encerradas 1']);
    expect(rows()).toHaveLength(2);
    expect(el.textContent).toContain('em jogo');
    expect(el.textContent).toContain('pausada');
    expect(el.textContent).toContain('como Bia');
  });

  it('abre em Encerradas se nada está em jogo, e o selo diz vencida, perdida ou encerrada', async () => {
    const { el } = await render([
      table(1, { phase: 'ended', ending: 'won' }),
      table(2, { phase: 'ended', ending: 'lost' }),
      table(3, { phase: 'ended' }),
    ]);
    expect(el.querySelector('[role=tab][aria-selected=true]')?.textContent).toContain('Encerradas');
    const text = el.textContent ?? '';
    expect(text).toContain('vencida');
    expect(text).toContain('perdida');
    expect(text).toContain('encerrada');
  });

  it('abrir avisa qual mesa', async () => {
    const { el, host } = await render([table(1)]);
    el.querySelector<HTMLButtonElement>('dv-record button')?.click();
    expect(host.opened).toEqual(['t1']);
  });

  it('com pouca mesa não há busca; com 7 ou mais há', async () => {
    const six = await render(Array.from({ length: 6 }, (_, i) => table(i + 1)));
    expect(six.search()).toBeNull();
    TestBed.resetTestingModule();
    const seven = await render(Array.from({ length: 7 }, (_, i) => table(i + 1)));
    expect(seven.search()).not.toBeNull();
    expect(seven.el.querySelector('label')?.textContent).toContain('Buscar por campanha');
  });

  it('a busca filtra pelo nome da campanha, sem ligar para caixa nem acento, e atualiza a contagem', async () => {
    const many = Array.from({ length: 6 }, (_, i) => table(i + 1));
    const { tabs, rows, type } = await render([
      ...many,
      table(7, { title: 'A Torre de Sal', phase: 'ended' }),
      table(8, { title: 'Sombra do Vale' }),
    ]);
    await type('sombra');
    expect(rows()).toHaveLength(1);
    expect(tabs()).toEqual(['Em jogo 1', 'Encerradas 0']);
    await type('TÓRRE');
    expect(tabs()).toEqual(['Em jogo 0', 'Encerradas 1']);
    await type('torrre');
    expect(tabs()).toEqual(['Em jogo 0', 'Encerradas 0']);
  });

  it('busca sem resultado diz o que procurou e em que aba', async () => {
    const { el, type } = await render(Array.from({ length: 7 }, (_, i) => table(i + 1)));
    await type('zzz');
    expect(el.textContent).toContain('Nenhuma mesa de campanha com “zzz” em Em jogo.');
  });

  it('aba vazia explica', async () => {
    const { el, fixture } = await render([table(1)]);
    (el.querySelectorAll('[role=tab]')[1] as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(el.textContent).toContain('Nenhuma mesa encerrada ainda.');
  });

  it('o mesmo nome em mais de uma mesa mostra dia e hora exatos para se distinguirem', async () => {
    const { el } = await render([table(1, { title: 'Igual' }), table(2, { title: 'Igual' })]);
    expect(el.textContent).not.toMatch(/\bhoje\b/);
  });
});
