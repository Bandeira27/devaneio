/** O texto sem acento e em minúsculas, para buscar e comparar nomes como quem digita os escreve. */
export function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}
