import { toIds, toNames, type FormulaName } from './formula-names';

const names: FormulaName[] = [
  { id: 'FOR', name: 'Força' },
  { id: 'AGI', name: 'Agilidade' },
  { id: 'FE', name: 'Fé' },
  { id: 'PONTOS_DE_FE', name: 'Pontos de Fé' },
];

describe('nomes numa conta', () => {
  it('a conta se lê com os nomes; dados, números e o que não se conhece ficam', () => {
    expect(toNames('1d6 + FOR', names)).toBe('1d6 + Força');
    expect(toNames('-(PONTOS_DE_FE + FE) / 2', names)).toBe('-(Pontos de Fé + Fé) / 2');
    expect(toNames('2d6 + XYZ', names)).toBe('2d6 + XYZ');
    expect(toNames('if FOR >= 3 then 1d8 else 1', names)).toBe('if Força >= 3 then 1d8 else 1');
  });

  it('e se escreve com eles, sem ligar para acento nem maiúscula; a sigla também vale', () => {
    expect(toIds('1d6 + Força', names)).toBe('1d6 + FOR');
    expect(toIds('forca', names)).toBe('FOR');
    expect(toIds('FOR + 1', names)).toBe('FOR + 1');
    expect(toIds('1 + for', names)).toBe('1 + FOR');
    expect(toIds('pontos de fe + fé', names)).toBe('PONTOS_DE_FE + FE');
    expect(toIds('Forçado', names)).toBe('Forçado'); // outra palavra
  });

  it('ida e volta não muda a conta', () => {
    for (const text of ['1', '1d4', 'FOR', '-(FOR + 1)', 'max(1, FE) * PONTOS_DE_FE', 'XYZ + ']) {
      expect(toIds(toNames(text, names), names)).toBe(text);
    }
  });

  it('um nome que não se distingue de outro, ou das palavras da conta, continua na sigla', () => {
    const odd: FormulaName[] = [
      { id: 'A', name: 'Sorte' },
      { id: 'B', name: 'sorte' },
      { id: 'C', name: 'Max' },
      { id: 'D', name: '1d6' },
      { id: 'E', name: 'FOR' },
      { id: 'FOR', name: 'Força' },
    ];
    expect(toNames('A + B + C + D + E + FOR', odd)).toBe('A + B + C + D + E + Força');
  });
});
