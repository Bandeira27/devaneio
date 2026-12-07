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

  it('é decoração escondida do leitor de tela e mostra a face que o motor sorteou', async () => {
    const fixture = await render();
    const scene = (fixture.nativeElement as HTMLElement).querySelector('dv-dice-scene');
    expect(scene?.getAttribute('aria-hidden')).toBe('true');
    expect(scene?.textContent).toContain('17');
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
    expect(root.querySelector('.dice__face')?.textContent).toContain('3');
    expect(root.querySelector('dv-dice-scene')?.classList).toContain('dice--animated');
  });
});
