import { amountRange, rangeText } from './amount-range';
import type { FormulaName } from './formula-names';

const names: FormulaName[] = [
  { id: 'FOR', name: 'Força', min: 1, max: 5 },
  { id: 'FE', name: 'Fé', min: 0, max: 10 },
];

describe('entre quanto e quanto uma quantia dá', () => {
  it.each([
    ['3', 3, 3, false],
    ['1d4', 1, 4, false],
    ['2d6 + 1', 3, 13, false],
    ['FOR', 1, 5, true],
    ['1d6 + FOR', 2, 11, true],
    ['FOR - FE', -9, 5, true],
    ['-1d4 + 2', -2, 1, false],
  ])('%s vai de %i a %i', (text, min, max, sheet) => {
    expect(amountRange(text, names)).toEqual({ min, max, sheet });
  });

  it('do que não sabe somar (parênteses, funções, nomes que não existem), não inventa', () => {
    for (const text of ['', '1d4 +', '(FOR + 1) * 2', 'max(1, FOR)', 'XYZ', '1d', '2 3']) {
      expect(amountRange(text, names)).toBeNull();
    }
  });

  it('em palavras: nada num número, e o que vem da ficha se diz', () => {
    expect(rangeText('3', names)).toBe('');
    expect(rangeText('1d4', names)).toBe('(de 1 a 4)');
    expect(rangeText('FOR', names)).toBe('(de 1 a 5, conforme a ficha)');
    expect(rangeText('max(1, FOR)', names)).toBe('');
  });

  it('dano e cura não passam para baixo de zero', () => {
    expect(rangeText('FOR - 3', names, 0)).toBe('(de 0 a 2, conforme a ficha)');
  });
});
