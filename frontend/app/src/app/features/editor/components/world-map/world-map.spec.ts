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

  describe('ligar', () => {
    /** Aperta "Ligar" com um item aberto (a Ponte é a única que se liga a algo, e só à Forja). */
    async function linking(open: string) {
      const view = await render();
      const { root, host, fixture } = view;
      host.open.set({ kind: 'location', id: open });
      await fixture.whenStable();
      const click = async (button: HTMLElement | null) => {
        button?.click();
        await fixture.whenStable();
      };
      const toggle = () => byRole(root, 'button', /^(Ligar|Cancelar)$/);
      await click(toggle());
      return { ...view, click, toggle, ask: () => byRole(root, 'status')?.textContent?.trim() };
    }

    it('o item aberto é o primeiro, e o clique no outro liga, sem abrir nada', async () => {
      const { card, click, host, ask } = await linking('ponte');
      expect(ask()).toBe('Escolha a quem ligar “Ponte”.');
      expect(card('Vila').getAttribute('aria-disabled')).toBe('true');
      await click(card('Vila')); // não serve: continua esperando
      expect(host.linked()).toBe('');
      await click(card('Forja'));
      expect([host.linked(), host.picked(), ask()]).toEqual(['ponte>forja', null, undefined]);
      await click(card('Forja')); // de volta ao normal: abre
      expect(host.picked()?.id).toBe('forja');
    });

    it('se o aberto não tem a quem se ligar, escolhem-se os dois; clicar de novo no primeiro o solta', async () => {
      const { card, click, host, ask } = await linking('vila');
      expect(ask()).toBe('Escolha o primeiro dos dois.');
      await click(card('Ponte'));
      expect(ask()).toBe('Escolha a quem ligar “Ponte”.');
      await click(card('Ponte'));
      expect(ask()).toBe('Escolha o primeiro dos dois.');
      await click(card('Ponte'));
      await click(card('Forja'));
      expect(host.linked()).toBe('ponte>forja');
    });

    it('"Cancelar", Esc ou o mapa mudar desistem', async () => {
      const { card, click, toggle, press, host, fixture, ask } = await linking('ponte');
      expect(toggle()?.textContent).toContain('Cancelar');
      await click(toggle());
      expect(ask()).toBeUndefined();
      await click(toggle());
      await press('Escape');
      expect(ask()).toBeUndefined();
      await click(toggle());
      host.map.set(placesMap(campaign));
      await fixture.whenStable();
      expect(ask()).toBeUndefined();
      await click(card('Forja'));
      expect(host.linked()).toBe('');
    });

    it('pelo teclado: o foco vai ao mapa, e as setas levam ao outro', async () => {
      const { card, press } = await linking('ponte');
      expect(document.activeElement).toBe(card('Ponte'));
      await press('ArrowDown');
      expect(document.activeElement).toBe(card('Forja'));
    });
  });

  it('só a linha que mudou de caminho surge aos poucos, e nenhuma ao abrir', async () => {
    const { root, host, fixture } = await render();
    const fresh = () =>
      [...root.querySelectorAll('svg g')].map((g) => g.classList.contains('fresh'));
    expect(fresh()).toEqual([false, false]);
    const [vila, ponte, forja] = campaign.locations;
    const locations = [vila, { ...ponte, connections: ['vila', 'forja'] }, forja];
    host.map.set(placesMap({ ...campaign, locations } as typeof campaign));
    await fixture.whenStable();
    expect(fresh()).toEqual([false, false, true]);
  });

  describe('rolar o quadro até o cartão aberto', () => {
    afterEach(() => vi.unstubAllGlobals());

    /** O mapa já aberto, com o que se pediu de rolagem ao quadro (o jsdom não rola). */
    async function scrolling(reduced = false) {
      vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
      const view = await render();
      const scrollTo = vi.fn();
      (view.root.querySelector('[data-frame]') as HTMLElement).scrollTo = scrollTo;
      const open = async (id: string) => {
        view.host.open.set({ kind: 'location', id });
        await view.fixture.whenStable();
      };
      return { ...view, scrollTo, open };
    }

    it('editar não o tira de onde a pessoa está; abrir outro cartão, sim, suavemente', async () => {
      const { host, scrollTo, open } = await scrolling();
      const [first, ...others] = campaign.locations;
      const renamed = {
        ...campaign,
        locations: [{ ...first, id: 'vila-nova', name: 'Vila nova' }, ...others],
      };
      host.map.set(placesMap(renamed as typeof campaign));
      await open('vila-nova');
      expect(scrollTo).not.toHaveBeenCalled();
      await open('ponte');
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ behavior: 'smooth' }),
      );
    });

    it('com movimento reduzido, vai direto', async () => {
      const { scrollTo, open } = await scrolling(true);
      await open('ponte');
      expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'auto' }));
    });
  });
});
