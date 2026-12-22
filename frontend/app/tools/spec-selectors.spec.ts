import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '../src');

/**
 * Catraca dos seletores de classe nos specs: quantos `querySelector`/`querySelectorAll` ainda procuram por classe CSS
 * (`.x`, `a.x`). O que o usuário enxerga tem papel e nome (`byRole` de `src/app/testing/query.ts`); a classe é um detalhe
 * de implementação, e o teste que a usa quebra quando ela muda de lugar sem que nada tenha mudado para quem usa.
 *
 * O teto só pode baixar: ao migrar uma tela, baixe `CEILING` para o novo total (o teste falha também se o total for menor
 * que o teto, para ninguém deixar folga). Uma classe nova só entra onde papel e nome não alcançam (estrutura, rolagem,
 * camada), e então outra sai. Ver a #153.
 */
const CEILING = 382;

const CLASS_QUERY = /querySelector(All)?(<[^>]*>)?\(\s*(['"`])[^'"`]*\.[a-zA-Z_-][^'"`]*\3/g;

function specs(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? specs(path) : entry.name.endsWith('.spec.ts') ? [path] : [];
  });
}

describe('seletores de classe nos specs (catraca)', () => {
  const total = specs(srcDir).reduce(
    (sum, file) => sum + (readFileSync(file, 'utf-8').match(CLASS_QUERY)?.length ?? 0),
    0,
  );

  it('não passa do teto', () => {
    expect(total).toBeLessThanOrEqual(CEILING);
  });

  it('o teto é o total: ao migrar uma tela, baixe CEILING', () => {
    expect(total).toBe(CEILING);
  });
});
