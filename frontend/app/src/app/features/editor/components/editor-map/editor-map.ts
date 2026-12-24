import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { canLink, type ItemRef } from '@shared/game/links';
import { placesMap, plotMap, type MapCard } from '@shared/game/world-map';
import { EditorDesk, type MapLayer } from '../../editor-desk';
import { EditorStore } from '../../editor.store';
import { WorldMapView } from '../world-map/world-map';

const EMPTY = { cards: [], lines: [], width: 0, height: 0, islandsTop: null };

/**
 * O mapa do Mundo ligado à campanha aberta: escolher um cartão abre o item ao lado, arrastar de um a outro os liga (com
 * desfazer) e o "+" cria um local ou marco, já aberto e com o nome selecionado.
 */
@Component({
  selector: 'dv-editor-map',
  imports: [WorldMapView],
  templateUrl: './editor-map.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EditorMap {
  protected readonly desk = inject(EditorDesk);
  protected readonly store = inject(EditorStore);

  protected readonly map = computed(() => {
    const campaign = this.store.campaign();
    if (campaign === null) {
      return EMPTY;
    }
    return this.desk.layer() === 'locais' ? placesMap(campaign) : plotMap(campaign);
  });
  /** O item aberto, se tem posição. */
  protected readonly open = computed<ItemRef | null>(() => {
    const [section, position] = [this.desk.section(), this.desk.position()];
    const item =
      section && position !== null ? this.store.campaign()?.[section.list][position] : null;
    return section && item ? { kind: section.kind, id: item.id } : null;
  });
  /** Ao lado está a página de um grupo sem itens, que já tem o próprio baú. */
  protected readonly besideEmpty = computed(() => {
    const section = this.desk.section();
    return (
      section !== null &&
      this.desk.position() === null &&
      this.store.campaign()?.[section.list].length === 0
    );
  });
  /** O local do NPC aberto: ele não tem cartão, mas o mapa mostra onde está. */
  protected readonly holder = computed(() => {
    const open = this.open();
    return open?.kind === 'npc'
      ? (this.store.campaign()?.npcs.find((n) => n.id === open.id)?.location_id ?? '')
      : '';
  });
  protected readonly canLink = computed(() => {
    const campaign = this.store.campaign();
    return (from: ItemRef, to: ItemRef): boolean =>
      campaign !== null && canLink(campaign, from, to);
  });

  protected show(layer: MapLayer): void {
    this.desk.layer.set(layer);
  }

  protected link({ from, to }: { from: MapCard; to: MapCard }): void {
    const said =
      from.kind === 'beat'
        ? `“${to.label}” agora vem depois de “${from.label}”.`
        : `“${from.label}” e “${to.label}” agora têm caminho.`;
    this.store.link(from, to, said);
  }

  protected create(): void {
    this.desk.create(this.desk.layer() === 'locais' ? 'location' : 'beat');
  }
}
