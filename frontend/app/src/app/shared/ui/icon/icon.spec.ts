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
});
