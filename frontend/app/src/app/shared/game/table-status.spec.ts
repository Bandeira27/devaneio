import {
  SEARCH_FROM,
  defaultTab,
  matchesQuery,
  sealOf,
  tabOfPhase,
  tabFromSlug,
  tabSlug,
} from './table-status';

describe('tabOfPhase', () => {
  it('sala de espera, em jogo e pausada ficam em "em jogo"; encerrada fica em "encerradas"', () => {
    expect(['lobby', 'running', 'paused'].map((p) => tabOfPhase(p as 'lobby'))).toEqual([
      'live',
      'live',
      'live',
    ]);
    expect(tabOfPhase('ended')).toBe('ended');
  });
});

describe('sealOf', () => {
  it('diz a fase de uma mesa aberta, com o tom dela e sem ícone', () => {
    expect(sealOf({ phase: 'lobby', ending: null })).toEqual({
      label: 'na sala de espera',
      tone: 'info',
      icon: null,
    });
    expect(sealOf({ phase: 'running', ending: null }).label).toBe('em jogo');
    expect(sealOf({ phase: 'paused', ending: null }).tone).toBe('warn');
  });

  it('numa mesa encerrada o desfecho toma o lugar de "encerrada", com ícone (nunca só a cor)', () => {
    expect(sealOf({ phase: 'ended', ending: 'won' })).toEqual({
      label: 'vencida',
      tone: 'ok',
      icon: 'check',
    });
    expect(sealOf({ phase: 'ended', ending: 'lost' })).toEqual({
      label: 'perdida',
      tone: 'danger',
      icon: 'danger',
    });
  });

  it('encerrada sem desfecho (a antiga, ou a que o anfitrião encerrou) diz só "encerrada"', () => {
    expect(sealOf({ phase: 'ended', ending: null })).toEqual({
      label: 'encerrada',
      tone: 'neutral',
      icon: null,
    });
  });

  it('um desfecho numa mesa que não está encerrada é ignorado', () => {
    expect(sealOf({ phase: 'running', ending: 'won' }).label).toBe('em jogo');
  });
});

describe('defaultTab', () => {
  it('abre em "em jogo" e, se ela está vazia, em "encerradas"', () => {
    expect(defaultTab({ live: 2, ended: 5 })).toBe('live');
    expect(defaultTab({ live: 0, ended: 5 })).toBe('ended');
    expect(defaultTab({ live: 0, ended: 0 })).toBe('live');
  });
});

describe('o nome da tab na URL', () => {
  it('vai e volta, e o que não existe vira nada', () => {
    expect(tabSlug('ended')).toBe('encerradas');
    expect(tabFromSlug('encerradas')).toBe('ended');
    expect(tabFromSlug('arquivadas')).toBe('archived');
    expect(tabFromSlug('em-jogo')).toBe('live');
    expect(tabFromSlug('qualquer-coisa')).toBeNull();
    expect(tabFromSlug(null)).toBeNull();
  });
});

describe('matchesQuery', () => {
  it('ignora caixa e acento, e uma busca vazia deixa tudo passar', () => {
    expect(matchesQuery('A Sombra do Vale', 'sombra')).toBe(true);
    expect(matchesQuery('O Farol Esquecido', 'FAROL')).toBe(true);
    expect(matchesQuery('Mar de Cinzas', 'cínza')).toBe(true);
    expect(matchesQuery('Mar de Cinzas', 'sombra')).toBe(false);
    expect(matchesQuery('Mar de Cinzas', '   ')).toBe(true);
  });
});

describe('SEARCH_FROM', () => {
  it('a busca aparece a partir de 7 mesas', () => {
    expect(SEARCH_FROM).toBe(7);
  });
});
