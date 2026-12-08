import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { oklchToSrgb, type Rgb } from './color';
import { decodePng, type Png } from './png';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const spritesDir = join(root, 'public/sprites');
const tokens = readFileSync(join(root, 'src/styles/tokens.css'), 'utf-8');

/** Peso máximo de uma folha de sprites: a mesa carrega todas ao rolar o primeiro dado. */
const MAX_BYTES = 48 * 1024;
/** Os quadros são múltiplos de 8, como a grade dos ícones, e cada pixel do sprite vale um `--dv-pixel`. */
const GRID = 8;
/** Distância (OKLab) tolerada entre uma cor do sprite e o token que ela deve imitar: abaixo de 0,02 ninguém vê. */
const TOLERANCE = 0.02;

type Palette = Record<string, string | string[]>;
const palette = JSON.parse(
  readFileSync(join(root, 'tools/sprites-paleta.json'), 'utf-8'),
) as Palette;

function hexToRgb(hex: string): Rgb {
  return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as unknown as Rgb;
}

function token(name: string): Rgb {
  const raw = new RegExp(`${name}:\\s*oklch\\(([\\d.]+)%\\s+([\\d.]+)\\s+([\\d.]+)\\)`).exec(
    tokens,
  );
  if (!raw) {
    throw new Error(`token ${name} não é um oklch simples`);
  }
  return oklchToSrgb(Number(raw[1]) / 100, Number(raw[2]), Number(raw[3]));
}

function oklab([r, g, b]: Rgb): [number, number, number] {
  const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function distance(a: Rgb, b: Rgb): number {
  const [x, y] = [oklab(a), oklab(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

function opaqueColors(png: Png): Set<string> {
  const found = new Set<string>();
  for (let at = 0; at < png.data.length; at += 4) {
    if (png.data[at + 3] === 255) {
      found.add(
        [0, 1, 2].map((i) => (png.data[at + i] ?? 0).toString(16).padStart(2, '0')).join(''),
      );
    }
  }
  return found;
}

const sheets = readdirSync(spritesDir).filter((name) => name.endsWith('.png'));
const allowed = new Set(
  Object.values(palette)
    .flat()
    .map((hex) => hex.slice(1).toLowerCase()),
);

describe('a paleta única dos sprites', () => {
  it('tem um contorno e, no máximo, 3 tons por material', () => {
    expect(typeof palette['contorno']).toBe('string');
    for (const [material, tones] of Object.entries(palette)) {
      if (Array.isArray(tones)) {
        expect(tones.length, material).toBeLessThanOrEqual(3);
      }
    }
  });

  it('imita os metais da moldura (bronze) e o contorno escuro, dentro da tolerância', () => {
    const bronze = palette['bronze'];
    if (!Array.isArray(bronze)) {
      throw new Error('bronze deve ser uma lista de tons');
    }
    ['--dv-frame-hi', '--dv-frame-mid', '--dv-frame-lo'].forEach((name, i) => {
      expect(distance(hexToRgb(bronze[i] ?? ''), token(name)), name).toBeLessThan(TOLERANCE);
    });
    const outline = hexToRgb(String(palette['contorno']));
    expect(distance(outline, token('--dv-frame-seam'))).toBeLessThan(TOLERANCE * 2);
  });
});

describe('as folhas de sprites em public/sprites', () => {
  it('há ao menos uma folha para conferir', () => {
    expect(sheets.length).toBeGreaterThan(0);
  });

  describe.each(sheets)('%s', (name) => {
    const file = join(spritesDir, name);
    const png = decodePng(readFileSync(file));

    it('só usa cores da paleta, sem meio-tom nem transparência parcial', () => {
      let partial = 0;
      for (let at = 3; at < png.data.length; at += 4) {
        const alpha = png.data[at];
        partial += alpha === 0 || alpha === 255 ? 0 : 1;
      }
      expect(partial).toBe(0);
      const outside = [...opaqueColors(png)].filter((hex) => !allowed.has(hex));
      expect(outside).toEqual([]);
    });

    it('tem quadros quadrados, de lado múltiplo de 8, e cabe no peso máximo', () => {
      expect(png.height % GRID).toBe(0);
      expect(png.width % png.height).toBe(0);
      expect(statSync(file).size).toBeLessThanOrEqual(MAX_BYTES);
    });
  });

  it('mao.json descreve a folha da mão: lado, quadros e quadro de soltura', () => {
    const meta = JSON.parse(readFileSync(join(spritesDir, 'mao.json'), 'utf-8')) as {
      size: number;
      frames: number;
      release: { frame: number };
    };
    const png = decodePng(readFileSync(join(spritesDir, 'mao.png')));
    expect(png.height).toBe(meta.size);
    expect(png.width).toBe(meta.size * meta.frames);
    expect(meta.release.frame).toBeLessThan(meta.frames);
  });

  it('a cena do dado solta o dado no quadro e no ponto que mao.json diz', () => {
    const meta = JSON.parse(readFileSync(join(spritesDir, 'mao.json'), 'utf-8')) as {
      frames: number;
      release: { frame: number; x: number; y: number };
    };
    const css = readFileSync(join(root, 'src/app/shared/ui/dice-scene/dice-scene.css'), 'utf-8');
    // o voo começa quando o dado some da mão
    const percent = ((meta.release.frame / (meta.frames - 1)) * 100).toFixed(2);
    expect(css).toMatch(
      new RegExp(`\\b0%,\\s*${percent.replace('.', '\\.')}% \\{\\s*transform: translate\\(`),
    );
    // e parte de onde ele estava: a mão de 16 rem rente ao pé da cena de 17 rem, o voo a 55 % da altura
    const x = meta.release.x * 0.125;
    const y = 1 + meta.release.y * 0.125 - 17 * 0.55;
    const start = /translate\(calc\(([\d.]+)rem - 70cqw\), (-?[\d.]+)rem\)/.exec(css);
    expect(Number(start?.[1])).toBeCloseTo(x, 3);
    expect(Number(start?.[2])).toBeCloseTo(y, 3);
  });
});
