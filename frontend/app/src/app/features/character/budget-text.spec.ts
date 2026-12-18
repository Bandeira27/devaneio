import { budgetText } from './budget-text';

describe('budgetText', () => {
  it('diz que tudo foi gasto quando a soma bate', () => {
    expect(budgetText(8, 0)).toBe('Total de 8 pontos: tudo gasto.');
  });

  it('diz quantos pontos faltam, no singular e no plural', () => {
    expect(budgetText(8, 1)).toBe('Total de 8 pontos: falta gastar 1 ponto.');
    expect(budgetText(8, 3)).toBe('Total de 8 pontos: faltam gastar 3 pontos.');
  });

  it('diz quantos pontos passam, no singular e no plural', () => {
    expect(budgetText(8, -1)).toBe('Total de 8 pontos: passa 1 ponto.');
    expect(budgetText(8, -2)).toBe('Total de 8 pontos: passam 2 pontos.');
  });
});
