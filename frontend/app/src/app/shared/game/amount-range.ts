import type { FormulaName } from './formula-names';

/** O menor e o maior resultado de uma quantia, e se ela depende dos números de uma ficha. */
export interface AmountRange {
  min: number;
  max: number;
  sheet: boolean;
}

const TERM = /\s*([+-]?)\s*(\d+d\d+|\d+|[A-Za-z_][A-Za-z0-9_]*)(?![A-Za-z0-9_(])/y;

/**
 * Entre quanto e quanto uma quantia dá: `1d6 + FOR` com Força de 1 a 5 vai de 2 a 11. Só soma e subtrai números, dados e
 * nomes, que é o que quase toda quantia tem; do resto (parênteses, funções) devolve `null`, em vez de arriscar um número
 * diferente do que o servidor calcularia.
 */
export function amountRange(formula: string, names: readonly FormulaName[]): AmountRange | null {
  const text = formula.trim();
  const range: AmountRange = { min: 0, max: 0, sheet: false };
  let at = 0;
  while (at < text.length) {
    TERM.lastIndex = at;
    const [all = '', sign = '', term = ''] = TERM.exec(text) ?? [];
    if (all === '' || (at > 0 && sign === '')) {
      return null;
    }
    const known = names.find((n) => n.id === term);
    const dice = /^(\d+)d(\d+)$/.exec(term);
    let min = Number(term);
    let max = min;
    if (known !== undefined) {
      ({ min, max } = known);
      range.sheet = true;
    } else if (dice !== null) {
      min = Number(dice[1]);
      max = min * Number(dice[2]);
    } else if (Number.isNaN(min)) {
      return null;
    }
    range.min += sign === '-' ? -max : min;
    range.max += sign === '-' ? -min : max;
    at += all.length;
  }
  return at === 0 ? null : range;
}

/** A faixa em palavras, para ler logo depois da quantia; `''` num número certo ou no que não se sabe calcular. */
export function rangeText(
  formula: string,
  names: readonly FormulaName[],
  floor = -Infinity,
): string {
  const range = amountRange(formula, names);
  if (range === null || (range.min === range.max && !range.sheet)) {
    return '';
  }
  const [min, max] = [Math.max(floor, range.min), Math.max(floor, range.max)];
  return `(de ${min} a ${max}${range.sheet ? ', conforme a ficha' : ''})`;
}
