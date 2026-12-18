import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { oklchToSrgb } from './color';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tokens = readFileSync(join(root, 'src/styles/tokens.css'), 'utf-8');
const favicon = readFileSync(join(root, 'public/favicon.svg'), 'utf-8');
const midir = readFileSync(join(root, 'src/app/shared/ui/midir/midir.html'), 'utf-8');

/** Resolve `--dv-nome` até um `oklch(...)`, seguindo `var(--dv-outro)`. */
function oklch(name: string): string {
  const raw = new RegExp(`${name}:\\s*([^;]+);`).exec(tokens)?.[1];
  if (!raw) {
    throw new Error(`token ${name} não existe`);
  }
  const clean = raw.replace(/\/\*.*?\*\//g, '').trim();
  const ref = /^var\((--dv-[\w-]+)\)$/.exec(clean);
  return ref?.[1] ? oklch(ref[1]) : clean;
}

/** O valor do token em hexadecimal (o favicon vive fora da página e não enxerga `var(--dv-...)`). */
function hex(name: string): string {
  const parts = /oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*\)/.exec(oklch(name));
  if (!parts) {
    throw new Error(`token ${name} não é um oklch simples`);
  }
  const [l, c, h] = [parts[1], parts[2], parts[3]].map(Number) as [number, number, number];
  return `#${oklchToSrgb(l / 100, c, h)
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** O desenho da Midir (dentro do `<g>` da figura), com cada `var(--dv-x)` trocado pelo hex do token. */
function figure(source: string, resolve: (token: string) => string): string {
  const open = '<g [attr.transform]="fit()">';
  const body = source.slice(source.indexOf(open) + open.length, source.lastIndexOf('</g>\n</svg>'));
  return body.replace(/var\((--dv-[\w-]+)\)/g, (_m, token: string) => resolve(token));
}

/**
 * O favicon roda fora da página e não enxerga os tokens, então `public/favicon.svg` tem cores fixas: é a única exceção à
 * regra de "cor só em `tokens.css`" (o lint de estilo não varre `public/`). Este teste a mantém honesta: o desenho tem de
 * ser o da Midir e cada cor, o valor atual do token que ela tinha, senão o favicon envelhece em silêncio.
 */
describe('o favicon da Midir', () => {
  it('a figura é a do componente, com as cores dos tokens em hexadecimal', () => {
    const open = '<g transform="translate(64 64) scale(0.86) translate(-64 -65)">';
    const body = favicon.slice(favicon.indexOf(open) + open.length, favicon.lastIndexOf('</g>'));
    expect(body).toBe(figure(midir, hex));
  });

  it('o disco usa as cores dos tokens do ícone', () => {
    expect(favicon).toContain(`fill="${hex('--dv-surface-1')}" stroke="${hex('--dv-bronze-low')}"`);
  });

  it('não sobra `var(--dv-...)` nem cor fora do hexadecimal', () => {
    expect(favicon).not.toContain('var(');
    expect(favicon).not.toMatch(/oklch\(|rgb\(/);
  });
});
