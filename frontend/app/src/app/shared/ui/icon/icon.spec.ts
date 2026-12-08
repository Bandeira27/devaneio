import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DvIcon } from './icon';
import { PIXELS, pixelPath } from './icon-pixels';

@Component({ imports: [DvIcon], template: `<dv-icon name="ok" size="sm" />` })
class Host {}

describe('DvIcon', () => {
  it('é decorativo: escondido do leitor de tela e sem foco', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = (fixture.nativeElement as HTMLElement).querySelector('dv-icon') as HTMLElement;
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(el.querySelector('svg')?.getAttribute('focusable')).toBe('false');
    expect(el.querySelector('path')?.getAttribute('d')).toBeTruthy();
    expect(el.classList.contains('icon--sm')).toBe(true);
  });

  it('todo ícone é uma grade de 8 por 8 e vira traço', () => {
    for (const [name, rows] of Object.entries(PIXELS)) {
      expect(rows.length, name).toBe(8);
      for (const row of rows) {
        expect(row, name).toMatch(/^[#.]{8}$/);
      }
      expect(pixelPath(rows), name).not.toBe('');
    }
  });

  it('o traço junta os pixels vizinhos de uma linha numa faixa só', () => {
    expect(pixelPath(['.##.#...'])).toBe('M1 0h2v1h-2zM4 0h1v1h-1z');
  });

  describe('consistência entre os ícones', () => {
    const bounds = (rows: readonly string[]) => {
      const xs = rows.flatMap((row) => [...row].flatMap((c, i) => (c === '#' ? [i] : [])));
      const ys = rows.flatMap((row, i) => (row.includes('#') ? [i] : []));
      return {
        left: Math.min(...xs),
        right: 7 - Math.max(...xs),
        top: Math.min(...ys),
        bottom: 7 - Math.max(...ys),
        width: Math.max(...xs) - Math.min(...xs) + 1,
        height: Math.max(...ys) - Math.min(...ys) + 1,
      };
    };

    it('as quatro setas têm o mesmo tamanho e peso: uma só, girada', () => {
      const count = (name: 'go' | 'back' | 'up' | 'down') =>
        PIXELS[name].join('').replaceAll('.', '').length;
      expect(new Set(['go', 'back', 'up', 'down'].map((n) => count(n as 'go'))).size).toBe(1);
      for (const name of ['go', 'back', 'up', 'down'] as const) {
        const b = bounds(PIXELS[name]);
        expect([b.width, b.height], name).toEqual([8, 8]);
      }
    });

    it('cada ícone ocupa quase toda a grade (7 ou 8 de largura ou de altura)', () => {
      for (const [name, rows] of Object.entries(PIXELS)) {
        const b = bounds(rows);
        expect(Math.max(b.width, b.height), name).toBeGreaterThanOrEqual(7);
      }
    });

    it('cada ícone está centrado, no que a grade permite', () => {
      for (const [name, rows] of Object.entries(PIXELS)) {
        const b = bounds(rows);
        expect(Math.abs(b.left - b.right), `${name} na horizontal`).toBeLessThanOrEqual(
          (8 - b.width) % 2,
        );
        expect(Math.abs(b.top - b.bottom), `${name} na vertical`).toBeLessThanOrEqual(
          (8 - b.height) % 2,
        );
      }
    });
  });
});
