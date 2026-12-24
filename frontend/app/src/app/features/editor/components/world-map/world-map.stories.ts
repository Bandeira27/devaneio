import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import type { Campaign } from '@contract/api_responses';
import { emptyCampaign, location, npc } from '../../../../shared/game/campaign-edit';
import type { ItemRef } from '../../../../shared/game/links';
import { placesMap, plotMap } from '../../../../shared/game/world-map';
import { CELULAR, DESKTOP, NOTEBOOK } from '../../../../testing/screen';
import { story } from '../../../../testing/story';
import { VALE } from '../../../../testing/workspace/campaign';
import type { MapLayer } from '../../editor-desk';
import { WorldMapView } from './world-map';

const KINDS = [
  'Vila',
  'Ponte',
  'Moinho',
  'Cripta',
  'Torre',
  'Taverna',
  'Floresta',
  'Poço',
  'Capela',
];
const OF = [
  'da Vela',
  'de Pedra Alta',
  'do Corvo',
  'Cinzenta',
  'do Norte',
  'dos Enforcados',
  'Velha',
];
const PEOPLE = ['Ana', 'Bento', 'Cora', 'Davi', 'Elza', 'Fausto', 'Gil', 'Hilda'];

/** Uma campanha sorteada (sempre a mesma), do tamanho pedido: caminhos entre vizinhos e gente em quase todo lugar. */
function crowd(count: number): Campaign {
  let seed = 7;
  const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const ways = Array.from({ length: count }, () => new Set<number>());
  const join = (a: number, b: number): void => {
    if (a !== b) {
      ways[a]?.add(b);
      ways[b]?.add(a);
    }
  };
  for (let i = 1; i < count; i++) {
    join(i, Math.max(0, i - 1 - Math.floor(random() * 6)));
  }
  for (let k = 0; k < count * 0.3; k++) {
    const a = Math.floor(random() * count);
    join(a, Math.min(count - 1, a + 1 + Math.floor(random() * 5)));
  }
  return {
    ...emptyCampaign('grande', 'Grande'),
    start_location_id: 'l0',
    locations: ways.map((near, i) => ({
      ...location(`l${i}`, `${KINDS[i % KINDS.length]} ${OF[(i * 3) % OF.length]}`),
      connections: [...near].map((j) => `l${j}`),
    })),
    npcs: Array.from({ length: count * 2 }, (_, i) => ({
      ...npc(`n${i}`, `${PEOPLE[i % PEOPLE.length]} ${i}`),
      location_id: `l${Math.floor(random() * count)}`,
    })),
  };
}

const DATA: Record<string, Campaign> = {
  vale: VALE,
  ilhas: {
    ...VALE,
    locations: [
      ...VALE.locations.map((l, i) =>
        i === 0 ? { ...l, connections: [...l.connections, 'poco'] } : l,
      ),
      location('poco', 'Poço sem fundo'),
      { ...location('farol', 'Farol'), connections: ['ilha'] },
      { ...location('ilha', 'Ilha do Farol'), connections: ['farol'] },
      location('sonho', 'O sonho'),
    ],
  },
  trinta: crowd(30),
  sessenta: crowd(60),
  vazia: { ...emptyCampaign('v', 'V'), locations: [] },
};

@Component({
  selector: 'dv-demo-world-map',
  imports: [WorldMapView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<dv-world-map
    [map]="map()"
    [layer]="shown()"
    [open]="open()"
    [locked]="locked()"
    (layerChange)="shown.set($event)"
    (picked)="open.set($event)"
  />`,
})
class DemoWorldMap {
  readonly data = input('vale');
  readonly layer = input<MapLayer>('locais');
  readonly item = input('');
  readonly locked = input(false);
  protected readonly shown = linkedSignal(() => this.layer());
  protected readonly open = linkedSignal<ItemRef | null>(() =>
    this.item() ? { kind: this.layer() === 'locais' ? 'location' : 'beat', id: this.item() } : null,
  );
  private readonly campaign = computed(() => DATA[this.data()] ?? VALE);
  protected readonly map = computed(() =>
    this.shown() === 'locais' ? placesMap(this.campaign()) : plotMap(this.campaign()),
  );
}

/** O mapa do Mundo (#171): clique num cartão para abri-lo, ou ande com as setas. A posição é calculada, não gravada. */
const meta: Meta = { title: 'Telas/Editor novo/Mapa em partes' };
export default meta;

const map = (attributes: string, globals = DESKTOP): StoryObj => ({
  ...story([DemoWorldMap], `<dv-demo-world-map ${attributes} />`),
  globals,
});

export const Cinco: StoryObj = map('item="vila"');
export const CincoCelular: StoryObj = map('item="vila"', CELULAR);
/** Um caminho só de ida (com seta) e o que não se alcança a partir do começo. */
export const Ilhas: StoryObj = map('data="ilhas" item="vila"');
export const Trinta: StoryObj = map('data="trinta" item="l12"');
export const TrintaNotebook: StoryObj = map('data="trinta" item="l12"', NOTEBOOK);
export const TrintaCelular: StoryObj = map('data="trinta" item="l12"', CELULAR);
export const Sessenta: StoryObj = map('data="sessenta" item="l30"');
export const Trama: StoryObj = map('layer="trama" item="forja-acesa"');
export const TramaCelular: StoryObj = map('layer="trama" item="forja-acesa"', CELULAR);
export const Vazio: StoryObj = map('data="vazia"');
export const SoLeitura: StoryObj = map('item="vila" [locked]="true"');
