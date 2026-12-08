import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(
  join(root, 'src/app/features/table/components/feed-list/feed-list.css'),
  'utf-8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/** Os seletores das regras cuja declaração usa `var(--fade)` (a memória por idade do feed). */
function fadedSelectors(): string[] {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => /var\(--fade\)/.test(body ?? ''))
    .flatMap(([, selectors]) => (selectors ?? '').split(',').map((s) => s.trim()));
}

describe('o desbotado do feed (memória por idade)', () => {
  it('existe: o feed desbota pelo menos o texto de leitura e a nota', () => {
    const selectors = fadedSelectors();
    expect(selectors).toEqual(
      expect.arrayContaining(['.feed__narration', '.feed__talk-text', '.feed__note']),
    );
  });

  it('só atinge o texto, nunca o evento inteiro: a cena do d20 recente fica em cor cheia', () => {
    const wholeEvent = fadedSelectors().filter((selector) =>
      /(^|[\s>+~])(\.feed__event|\.feed__talk|dv-dice-scene)(?![\w-])/.test(selector),
    );
    expect(wholeEvent).toEqual([]);
  });
});
