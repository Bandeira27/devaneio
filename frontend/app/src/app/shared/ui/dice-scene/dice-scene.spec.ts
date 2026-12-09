import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DvDiceScene } from './dice-scene';

@Component({
  imports: [DvDiceScene],
  template: `<dv-dice-scene [face]="face()" [faces]="faces()" [animate]="animate()" />`,
})
class Host {
  readonly face = signal<number | null>(17);
  readonly faces = signal<readonly [number, number] | null>(null);
  readonly animate = signal(false);
}

describe('DvDiceScene', () => {
  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    return fixture;
  }

  /** O quadro da folha de 20 faces que o dado pousado mostra (0 é a face 1). */
  function restFrame(root: HTMLElement): string | undefined {
    return root
      .querySelector<HTMLElement>('.dice__rest-sheet')
      ?.style.getPropertyValue('--dice-face');
  }

  it('é decoração escondida do leitor de tela e pousa na face que o motor sorteou', async () => {
    const fixture = await render();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('dv-dice-scene')?.getAttribute('aria-hidden')).toBe('true');
    expect(restFrame(root)).toBe('16');
  });

  it('sem animar, só o dado pousado: nem mão nem dado rolando', async () => {
    const fixture = await render();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.dice__rest')).not.toBeNull();
    expect(root.querySelector('.dice__hand')).toBeNull();
    expect(root.querySelector('.dice__fly')).toBeNull();
  });

  it('animando, a mão e o dado rolando entram, e a face continua a mesma', async () => {
    const fixture = await render();
    fixture.componentInstance.animate.set(true);
    fixture.componentInstance.face.set(3);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.dice__hand')).not.toBeNull();
    expect(root.querySelector('.dice__fly')).not.toBeNull();
    expect(restFrame(root)).toBe('2');
    expect(root.querySelector('dv-dice-scene')?.classList).toContain('dice--animated');
  });

  describe('com dois d6 (um teste de 2d6)', () => {
    async function pair(animate: boolean) {
      const fixture = await render();
      fixture.componentInstance.face.set(null);
      fixture.componentInstance.faces.set([5, 3]);
      fixture.componentInstance.animate.set(animate);
      await fixture.whenStable();
      return fixture.nativeElement as HTMLElement;
    }

    it('pousa os dois cubos, cada um no quadro da sua face (a folha do d6 começa na face 1)', async () => {
      const root = await pair(false);
      const sheets = [...root.querySelectorAll<HTMLElement>('.dice__rest-sheet')];
      expect(sheets.map((s) => s.style.getPropertyValue('--dice-face'))).toEqual(['4', '2']);
      expect(sheets.every((s) => s.getAttribute('src') === 'sprites/d6.png')).toBe(true);
      expect(root.querySelector('.dice__hand')).toBeNull();
    });

    it('animando, a mão lança os dois cubos', async () => {
      const root = await pair(true);
      expect(root.querySelector('.dice__hand')).not.toBeNull();
      expect(root.querySelectorAll('.dice__fly').length).toBe(2);
      expect(
        [...root.querySelectorAll('.dice__tumble-sheet')].every(
          (s) => s.getAttribute('src') === 'sprites/d6p.png',
        ),
      ).toBe(true);
    });

    it('o d20 continua igual quando não há par', async () => {
      const fixture = await render();
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelectorAll('.dice__rest-sheet').length).toBe(1);
      expect(root.querySelector('.dice__rest-sheet')?.getAttribute('src')).toBe('sprites/d20.png');
    });
  });
});
