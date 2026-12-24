import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { emptyCampaign, location, npc } from '@shared/game/campaign-edit';
import type { ItemRef } from '@shared/game/links';
import { placesMap, type MapCard } from '@shared/game/world-map';
import { byRole } from '../../../../testing/query';
import { WorldMapView } from './world-map';

const campaign = {
  ...emptyCampaign('c', 'C'),
  start_location_id: 'vila',
  locations: [
    { ...location('vila', 'Vila'), connections: ['ponte', 'forja'] },
    { ...location('ponte', 'Ponte'), connections: ['vila'] },
    { ...location('forja', 'Forja'), connections: ['vila'] },
  ],
  npcs: [{ ...npc('bram', 'Bram'), location_id: 'forja' }],
};

@Component({
  imports: [WorldMapView],
  template: `<dv-world-map
    layer="locais"
    [map]="map"
    [open]="open()"
    [holder]="holder()"
    [locked]="locked()"
    (picked)="picked.set($event)"
  />`,
})
class Host {
  readonly map = placesMap(campaign);
  readonly open = signal<ItemRef | null>({ kind: 'location', id: 'vila' });
  readonly holder = signal('');
  readonly locked = signal(false);
  readonly picked = signal<MapCard | null>(null);
}

describe('WorldMapView', () => {
  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    document.body.append(root);
    const card = (name: string) => byRole(root, 'button', new RegExp(`^${name}`)) as HTMLElement;
    const press = async (key: string) => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      await fixture.whenStable();
    };
    return { fixture, root, card, press, host: fixture.componentInstance };
  }

  it('cada cartão diz quem está nele e a que se liga; o aberto fica marcado', async () => {
    const { card } = await render();
    expect(card('Vila').getAttribute('aria-current')).toBe('true');
    expect(card('Vila').textContent).toContain('Liga-se a Ponte, Forja.');
    expect(card('Forja').textContent).toContain('Bram');
  });

  it('tocar num cartão avisa qual foi', async () => {
    const { card, host } = await render();
    card('Forja').click();
    expect(host.picked()).toMatchObject({ kind: 'location', id: 'forja', position: 2 });
  });

  it('é uma parada só de Tab, e as setas andam pelos cartões', async () => {
    const { root, card, press } = await render();
    const stops = () => root.querySelectorAll('.map [tabindex="0"]');
    expect(stops()).toHaveLength(1);
    card('Vila').focus();
    await press('ArrowRight');
    const first = document.activeElement;
    expect([card('Ponte'), card('Forja')]).toContain(first);
    await press(first === card('Ponte') ? 'ArrowDown' : 'ArrowUp');
    expect(document.activeElement).not.toBe(first);
    await press('ArrowLeft');
    expect(document.activeElement).toBe(card('Vila'));
    expect(stops()).toHaveLength(1);
  });

  it('com um NPC aberto, acende o local em que ele está', async () => {
    const { fixture, card, host } = await render();
    host.open.set({ kind: 'npc', id: 'bram' });
    host.holder.set('forja');
    await fixture.whenStable();
    expect(card('Forja').textContent).toContain('É onde está o NPC aberto.');
    expect(card('Forja').getAttribute('aria-current')).toBeNull();
    expect(card('Forja').getAttribute('tabindex')).toBe('0');
  });

  it('só para ler, não oferece criar', async () => {
    const { fixture, root, host } = await render();
    expect(byRole(root, 'button', 'Local')).not.toBeNull();
    host.locked.set(true);
    await fixture.whenStable();
    expect(byRole(root, 'button', 'Local')).toBeNull();
  });
});
