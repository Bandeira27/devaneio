/** O texto atual do campo (`input`, `textarea` ou `select`) que disparou o evento. */
export function fieldValue(event: Event): string {
  return (event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value;
}

/**
 * O número inteiro de um campo numérico: o número, `'empty'` se o autor apagou tudo, ou `null` se o texto ainda não é
 * um inteiro (o "-" no meio de "-3", "2.5"). Num `type="number"`, texto que o navegador não lê chega como `''`; o
 * `badInput` separa esse caso do campo vazio de verdade.
 */
export function integerOf(event: Event): number | 'empty' | null {
  const input = event.target as HTMLInputElement;
  const text = input.value.trim();
  if (text === '') {
    return input.validity?.badInput ? null : 'empty';
  }
  const value = Number(text);
  return Number.isInteger(value) ? value : null;
}
