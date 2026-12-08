import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DvDiceScene } from './dice-scene';

@Component({
  imports: [DvDiceScene],
  template: `<dv-dice-scene [face]="face()" [animate]="animate()" />`,
})
class Host {
  readonly face = signal(17);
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
});
