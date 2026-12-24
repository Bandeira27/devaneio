/**
 * As contas guardam os atributos e recursos pela sigla (`1d6 + FOR`), que é o que o servidor lê; quem escreve a campanha os
 * conhece pelo nome ("1d6 + Força"). Aqui se vai de um a outro. Funções puras; ida e volta devolve a mesma conta.
 */

/** Um atributo ou recurso que uma conta pode citar. */
export interface FormulaName {
  id: string;
  name: string;
  /** Entre que valores ele anda. */
  min: number;
  max: number;
}

/** O começo de um nome que é a conta inteira: "valor de Força". */
const VALUE_OF = 'valor de ';
/** As palavras da linguagem das contas: um atributo com um destes nomes continua na sigla. */
const RESERVED = new Set(['if', 'then', 'else', 'min', 'max', 'clamp', 'and', 'or', 'not']);
const WORD = /[\p{L}\p{N}_]/u;

/** O texto sem acento e em minúsculas, letra por letra: as posições continuam as mesmas. */
function plain(text: string): string {
  return [...text].map((c) => (c.normalize('NFD')[0] ?? c).toLowerCase()).join('');
}

/** Os nomes que se podem usar no lugar da sigla sem confundir com outra coisa, do mais comprido ao mais curto. */
function usable(names: readonly FormulaName[]): FormulaName[] {
  const ids = new Set(names.map((n) => plain(n.id)));
  return names
    .filter(({ id, name }) => {
      const text = plain(name);
      const same = names.filter((other) => plain(other.name) === text).length;
      const isOtherId = ids.has(text) && text !== plain(id);
      return /^\p{L}/u.test(name) && same === 1 && !isOtherId && !RESERVED.has(text);
    })
    .sort((a, b) => b.name.length - a.name.length);
}

/** A conta com os nomes no lugar das siglas, para ler e editar. */
export function toNames(formula: string, names: readonly FormulaName[]): string {
  const byId = new Map(usable(names).map((n) => [n.id, n.name]));
  const alone = byId.get(formula.trim());
  if (alone !== undefined) {
    return VALUE_OF + alone; // sozinho, "sofre Força de dano" não diria nada
  }
  return formula.replace(/[A-Za-z0-9_]+/g, (word) => byId.get(word) ?? word);
}

/** A conta com as siglas no lugar dos nomes, para guardar; o que não se conhece fica, e o servidor diz o que é. */
export function toIds(typed: string, names: readonly FormulaName[]): string {
  const text = typed.replace(/^\s*(?:o\s+)?valor\s+de\s+/i, '');
  const known = [
    ...usable(names).map((n) => ({ id: n.id, name: plain(n.name) })),
    ...names.map((n) => ({ id: n.id, name: plain(n.id) })).filter((n) => !RESERVED.has(n.name)),
  ].sort((a, b) => b.name.length - a.name.length);
  const chars = [...text];
  const low = plain(text);
  const inWord = (at: number): boolean => WORD.test(chars[at] ?? ' ');
  let result = '';
  let at = 0;
  while (at < chars.length) {
    const starts = inWord(at) && !(at > 0 && inWord(at - 1));
    const found = starts
      ? known.find((n) => low.startsWith(n.name, at) && !inWord(at + n.name.length))
      : undefined;
    result += found?.id ?? chars[at];
    at += found?.name.length ?? 1;
  }
  return result;
}
