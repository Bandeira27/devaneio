import { clockOf, whenOf } from './when';

const NOW = new Date(2026, 10, 16, 15, 0).getTime();
const ago = (days: number, hour = 9): number => new Date(2026, 10, 16 - days, hour).getTime();

describe('whenOf', () => {
  it('conta por dia do calendário, não por 24 horas', () => {
    expect(whenOf(ago(0, 1), NOW)).toBe('hoje');
    expect(whenOf(ago(1, 23), NOW)).toBe('ontem');
    expect(whenOf(ago(3), NOW)).toBe('há 3 dias');
  });

  it('a virada do horário de verão não muda a conta de dias', () => {
    const now = new Date(2026, 2, 10, 12).getTime();
    expect(whenOf(new Date(2026, 2, 3, 12).getTime(), now)).not.toBe('há 6 dias');
  });

  it('depois de uma semana mostra a data', () => {
    expect(whenOf(ago(10), NOW)).toMatch(/6/);
  });
});

describe('clockOf', () => {
  it('diz a hora hoje e ontem, e o dia quando é mais longe', () => {
    expect(clockOf(ago(0, 9), NOW)).toBe('às 09:00');
    expect(clockOf(ago(1, 22), NOW)).toBe('ontem, às 22:00');
    expect(clockOf(ago(3), NOW)).toMatch(/^em 13 de nov\.?, 09:00$/);
  });
});
