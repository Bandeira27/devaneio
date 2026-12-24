import { Injectable, computed, inject, linkedSignal } from '@angular/core';
import { settled } from '@shared/game/map-places';
import { placesMap, plotMap, type WorldMap } from '@shared/game/world-map';
import type { Campaign } from '@contract/api_responses';
import type { MapLayer } from '../../editor-desk';
import { EditorStore } from '../../editor.store';

const EMPTY: WorldMap = { cards: [], lines: [], width: 0, height: 0, islandsTop: null };

/**
 * Onde está cada cartão de cada camada do mapa enquanto o editor está aberto. Editar não tira nenhum do lugar; `organize`
 * volta à arrumação calculada. Não se grava na campanha nem no navegador: reabrir o editor começa arrumado.
 */
@Injectable()
export class MapPlaces {
  private readonly store = inject(EditorStore);
  private readonly layers = { locais: this.layerOf(placesMap), trama: this.layerOf(plotMap) };

  map(layer: MapLayer): WorldMap {
    return this.layers[layer].map();
  }

  /** Está tudo onde a arrumação calculada poria? */
  tidy(layer: MapLayer): boolean {
    return this.layers[layer].map() === this.layers[layer].auto();
  }

  organize(layer: MapLayer): void {
    this.layers[layer].map.set(this.layers[layer].auto());
  }

  private layerOf(draw: (campaign: Campaign) => WorldMap) {
    const auto = computed(() => {
      const campaign = this.store.campaign();
      return campaign === null ? EMPTY : draw(campaign);
    });
    const map = linkedSignal<WorldMap, WorldMap>({
      source: auto,
      computation: (next, before) => settled(next, before?.value),
    });
    return { auto, map };
  }
}
