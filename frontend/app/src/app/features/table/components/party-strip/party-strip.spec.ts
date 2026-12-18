import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Character } from '@contract/api_responses';
import { PartyStrip } from './party-strip';

function hero(id: string, name: string, hp: number): Character {
  return { id, name, attributes: {}, hp, max_hp: 10, resources: {}, inventory: [], sheet: {} };
}

@Component({
  imports: [PartyStrip],
  template: `<dv-party-strip [characters]="characters()" mine="bia" />`,
})
class Host {
  readonly characters = signal<Character[]>([hero('bia', 'Bia', 4), hero('caio', 'Caio', 0)]);
}

describe('PartyStrip: quem caiu', () => {
  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const rows = () =>
      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.party__member'));
    return { fixture, host: fixture.componentInstance, rows };
  }

  it('só quem está a 0 fica marcado como caído, e o selo continua dizendo', async () => {
    const { rows } = await render();
    expect(rows().map((r) => r.classList.contains('party__member--down'))).toEqual([false, true]);
    expect(rows()[1]?.textContent).toContain('fora de combate');
    expect(rows()[0]?.textContent).not.toContain('fora de combate');
  });

  it('curado, a linha volta ao normal', async () => {
    const { fixture, host, rows } = await render();
    host.characters.set([hero('bia', 'Bia', 4), hero('caio', 'Caio', 3)]);
    await fixture.whenStable();
    expect(rows().map((r) => r.classList.contains('party__member--down'))).toEqual([false, false]);
    expect(rows()[1]?.textContent).not.toContain('fora de combate');
  });

  it('o personagem que cai agora vira caído sem mexer nos outros', async () => {
    const { fixture, host, rows } = await render();
    host.characters.set([hero('bia', 'Bia', 0), hero('caio', 'Caio', 0)]);
    await fixture.whenStable();
    expect(rows().map((r) => r.classList.contains('party__member--down'))).toEqual([true, true]);
  });
});
