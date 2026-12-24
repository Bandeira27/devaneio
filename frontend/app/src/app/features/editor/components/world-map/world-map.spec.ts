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
    [map]="map()"
    [open]="open()"
    [holder]="holder()"
    [locked]="locked()"
    [canLink]="canLink"
    (linked)="linked.set($event.from.id + '>' + $event.to.id)"
    (picked)="picked.set($event)"
  />`,
})
class Host {
  readonly map = signal(placesMap(campaign));
  readonly open = signal<ItemRef | null>({ kind: 'location', id: 'vila' });
  readonly holder = signal('');
  readonly locked = signal(false);
  readonly picked = signal<MapCard | null>(null);
  readonly linked = signal('');
  readonly canLink = (from: ItemRef, to: ItemRef): boolean =>
    from.id === 'ponte' && to.id === 'forja';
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

  describe('arrastar para ligar', () => {
    /** Puxa do ponto de um cartão até o meio de outro (ou até um lugar vazio), em pixels de 16 por rem. */
    async function drag(from: string, to: string | null, end: 'up' | 'Escape' = 'up') {
      const view = await render();
      const { root, fixture, host } = view;
      const spot = (id: string) => host.map().cards.find((c) => c.id === id) as MapCard;
      const port = root.querySelector(`[data-port="${from}"]`) as HTMLElement;
      const at = to === null ? { x: 0, y: 0 } : { x: spot(to).x + 6, y: spot(to).y + 2 };
      const send = async (type: string, x: number, y: number) => {
        const init = {
          clientX: x * 16,
          clientY: y * 16,
          button: 0,
          bubbles: true,
          cancelable: true,
        };
        port.dispatchEvent(new MouseEvent(type, init));
        await fixture.whenStable();
      };
      await send('pointerdown', spot(from).x + 12, spot(from).y + 2);
      await send('pointermove', at.x, at.y);
      return {
        ...view,
        finish: async () => {
          if (end === 'up') {
            await send('pointerup', at.x, at.y);
          } else {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: end, bubbles: true }));
            await fixture.whenStable();
          }
        },
      };
    }

    it('soltar em quem aceita liga os dois; durante o arrasto ele fica aceso', async () => {
      const { card, host, finish } = await drag('ponte', 'forja');
      expect(card('Forja').classList).toContain('card--over');
      await finish();
      expect(host.linked()).toBe('ponte>forja');
      expect(card('Forja').classList).not.toContain('card--over');
    });

    it('soltar em quem não aceita, ou no vazio, não liga nada', async () => {
      for (const to of ['vila', null]) {
        const { host, finish } = await drag('ponte', to);
        await finish();
        expect(host.linked()).toBe('');
      }
    });

    it('Esc desiste no meio', async () => {
      const { card, host, finish } = await drag('ponte', 'forja', 'Escape');
      await finish();
      expect(card('Forja').classList).not.toContain('card--over');
      expect(host.linked()).toBe('');
    });

    it('um toque no ponto, sem andar, não liga', async () => {
      const { root, host, fixture } = await render();
      const port = root.querySelector('[data-port="ponte"]') as HTMLElement;
      const forja = host.map().cards.find((c) => c.id === 'forja') as MapCard;
      // O quadro pode ter rolado até o ponto cair sobre outro cartão: o dedo é que não andou.
      const init = { clientX: (forja.x + 6) * 16, clientY: (forja.y + 2) * 16, bubbles: true };
      port.dispatchEvent(new MouseEvent('pointerdown', init));
      port.dispatchEvent(new MouseEvent('pointerup', init));
      await fixture.whenStable();
      expect(host.linked()).toBe('');
    });

    it('se o mapa muda ou sai da tela no meio, o arrasto acaba, e o Esc volta a ser dos outros', async () => {
      for (const end of ['muda', 'sai'] as const) {
        const { host, fixture, finish } = await drag('ponte', 'forja');
        if (end === 'muda') {
          host.map.set(placesMap(campaign));
          await fixture.whenStable();
        } else {
          fixture.destroy();
        }
        const heard = vi.fn();
        document.body.addEventListener('keydown', heard, { once: true });
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(heard).toHaveBeenCalled();
        if (end === 'muda') {
          await finish();
        }
        expect(host.linked()).toBe('');
      }
    });
  });

  it('editar não tira o quadro de onde a pessoa está; abrir outro cartão, sim', async () => {
    const { root, host, fixture } = await render();
    const frame = root.querySelector('[data-frame]') as HTMLElement;
    frame.scrollLeft = 77;
    const [first, ...others] = campaign.locations;
    const renamed = {
      ...campaign,
      locations: [{ ...first, id: 'vila-nova', name: 'Vila nova' }, ...others],
    };
    host.map.set(placesMap(renamed as typeof campaign));
    host.open.set({ kind: 'location', id: 'vila-nova' });
    await fixture.whenStable();
    expect(frame.scrollLeft).toBe(77);
    host.open.set({ kind: 'location', id: 'ponte' });
    await fixture.whenStable();
    expect(frame.scrollLeft).not.toBe(77);
  });
});
