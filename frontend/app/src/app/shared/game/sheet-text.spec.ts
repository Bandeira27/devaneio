import { commaList, textLimit } from './sheet-text';

describe('texto da ficha', () => {
  it('a lista em português usa vírgula e "e" no fim', () => {
    expect(commaList([])).toBe('');
    expect(commaList(['a'])).toBe('a');
    expect(commaList(['a', 'b'])).toBe('a e b');
    expect(commaList(['a', 'b', 'c'])).toBe('a, b e c');
  });

  it('o tamanho de um campo é o dele ou o teto do tipo, e a escolha não tem', () => {
    expect(textLimit({ kind: 'text', max_length: null })).toBe(80);
    expect(textLimit({ kind: 'note', max_length: null })).toBe(1000);
    expect(textLimit({ kind: 'note', max_length: 300 })).toBe(300);
    expect(textLimit({ kind: 'choice', max_length: null })).toBeNull();
  });
});
