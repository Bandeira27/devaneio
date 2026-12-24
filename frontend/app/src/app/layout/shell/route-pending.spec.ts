import { TestBed } from '@angular/core/testing';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  NavigationStart,
  Router,
} from '@angular/router';
import { Subject } from 'rxjs';
import { CreatedCampaign } from '@core/catalog/created-campaign';
import { MIN_VISIBLE_MS, RoutePending } from './route-pending';

describe('RoutePending', () => {
  let events: Subject<unknown>;
  let router: { events: Subject<unknown>; url: string };
  let pending: RoutePending;

  beforeEach(() => {
    vi.useFakeTimers();
    events = new Subject();
    router = { events, url: '/' };
    TestBed.configureTestingModule({
      providers: [RoutePending, { provide: Router, useValue: router }],
    });
    pending = TestBed.inject(RoutePending);
  });

  afterEach(() => vi.useRealTimers());

  const start = () => events.next(new NavigationStart(1, '/x'));
  const end = () => events.next(new NavigationEnd(1, '/x', '/x'));

  it('`busy` vale do começo ao fim de toda navegação, mesmo a rápida', () => {
    start();
    expect(pending.busy()).toBe(true);
    end();
    expect(pending.busy()).toBe(false);
  });

  it('toda navegação mostra a cobertura na hora, mesmo a que acaba rápido', () => {
    expect(pending.visible()).toBe(false);
    start();
    expect(pending.visible()).toBe(true);
  });

  it('a cobertura fica ao menos o mínimo, mesmo que a navegação acabe antes (e `busy` cai na hora)', () => {
    start();
    vi.advanceTimersByTime(50);
    end();
    expect(pending.busy()).toBe(false);
    expect(pending.visible()).toBe(true);
    vi.advanceTimersByTime(MIN_VISIBLE_MS - 50 - 1);
    expect(pending.visible()).toBe(true);
    vi.advanceTimersByTime(2);
    expect(pending.visible()).toBe(false);
  });

  it('navegação que passa do mínimo tira a cobertura no instante em que acaba', () => {
    start();
    vi.advanceTimersByTime(MIN_VISIBLE_MS * 3);
    expect(pending.visible()).toBe(true);
    end(); // a tela pronta não espera mais a cobertura
    expect(pending.visible()).toBe(false);
    expect(pending.busy()).toBe(false);
  });

  it.each([
    ['cancelada', () => new NavigationCancel(1, '/x', 'não')],
    ['com erro', () => new NavigationError(1, '/x', new Error('falhou'))],
  ])('navegação %s também encerra a espera, respeitando o mínimo', (_nome, make) => {
    start();
    vi.advanceTimersByTime(10);
    events.next(make());
    expect(pending.busy()).toBe(false);
    expect(pending.visible()).toBe(true);
    vi.advanceTimersByTime(MIN_VISIBLE_MS);
    expect(pending.visible()).toBe(false);
  });

  it('navegação ignorada (mesma URL) não cobre nada: a tela não muda', () => {
    start();
    events.next(new NavigationSkipped(1, '/x', 'igual', 0));
    expect(pending.busy()).toBe(false);
    expect(pending.visible()).toBe(false);
  });

  it('dentro do mesmo editor (outro item, outra aba) não cobre nada, mas segue dizendo que está ocupado', () => {
    router.url = '/c/vale/roteiro/npcs/0';
    events.next(new NavigationStart(1, '/c/vale/roteiro/regras'));
    expect(pending.visible()).toBe(false);
    expect(pending.busy()).toBe(true);
    end();
    expect(pending.busy()).toBe(false);
    expect(pending.visible()).toBe(false);
  });

  it('entrar no editor, sair dele ou ir ao de outra campanha é trocar de tela', () => {
    for (const [from, to] of [
      ['/', '/c/vale/roteiro'],
      ['/c/vale/roteiro', '/c/vale/mesas'],
      ['/c/vale/roteiro', '/c/mar/roteiro'],
    ] as const) {
      router.url = from;
      events.next(new NavigationStart(1, to));
      expect(pending.visible()).toBe(true);
      end();
      vi.advanceTimersByTime(MIN_VISIBLE_MS);
    }
  });

  it('gravar a campanha nova só troca o endereço: não cobre a tela', () => {
    router.url = '/c/nova/roteiro/npcs/0';
    events.next(new NavigationStart(1, '/c/vale/roteiro/npcs/0'));
    expect(pending.visible()).toBe(true); // sem o recado de quem gravou, é outra campanha
    end();
    vi.advanceTimersByTime(MIN_VISIBLE_MS);
    TestBed.inject(CreatedCampaign).announce('vale');
    events.next(new NavigationStart(2, '/c/vale/roteiro/npcs/0'));
    expect(pending.visible()).toBe(false);
  });

  it('um redirecionamento (cancela e recomeça) mantém a cobertura sem piscar, e o mínimo conta desde a primeira', () => {
    start();
    vi.advanceTimersByTime(100);
    events.next(new NavigationCancel(1, '/x', 'redirecionado'));
    start();
    expect(pending.visible()).toBe(true);
    vi.advanceTimersByTime(100);
    end();
    expect(pending.visible()).toBe(true);
    vi.advanceTimersByTime(MIN_VISIBLE_MS - 200 + 1);
    expect(pending.visible()).toBe(false);
  });

  it('uma navegação nova durante a saída segura a cobertura até acabar', () => {
    start();
    end();
    vi.advanceTimersByTime(MIN_VISIBLE_MS - 10);
    start();
    vi.advanceTimersByTime(MIN_VISIBLE_MS * 2);
    expect(pending.visible()).toBe(true);
    end();
    expect(pending.visible()).toBe(false);
  });

  it('ao destruir, a saída pendente não deixa temporizador', () => {
    start();
    end();
    TestBed.resetTestingModule(); // destrói o serviço: o temporizador tem de ser limpo
    expect(vi.getTimerCount()).toBe(0);
  });
});
