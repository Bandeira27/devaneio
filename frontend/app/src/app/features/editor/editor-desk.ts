import { Injectable, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import type { Resource } from '@contract/api_responses';
import type { ItemKind } from '@shared/game/references';
import { filter, map } from 'rxjs';
import { SECTIONS, pathOfItem, sectionOfKind, type EditorPart } from './editor-sections';
import { EditorStore } from './editor.store';

/** O que o mapa mostra: os locais com os caminhos, ou a trama. */
export type MapLayer = 'locais' | 'trama';

/** Para onde o foco vai depois de uma operação que troca o que está na tela. */
export type FocusTarget = 'name' | 'title' | 'up' | 'down';

/** Um pedido de foco: o alvo e o item em cuja ficha ele está (a ficha de antes ainda está na tela quando ele nasce). */
export interface FocusRequest {
  target: FocusTarget;
  kind: ItemKind;
  /** A posição do item, ou `null` para a página do grupo. */
  position: number | null;
}

/** O que vem depois de `/c/<campanha>/roteiro` no endereço, sem a busca e a âncora. */
function placeOf(url: string): string[] {
  return (url.split(/[?#]/)[0] ?? '').split('/').slice(4);
}

/**
 * O que está aberto no editor, lido do endereço (`roteiro/npcs/2`: a posição, e não o id, que acompanha o nome enquanto se
 * digita). Quem cria, move, remove ou desfaz passa por aqui, para o endereço e o foco andarem junto com a campanha.
 * Vive com a página do editor, ao lado do `EditorStore`, que não conhece rotas.
 */
@Injectable()
export class EditorDesk {
  private readonly router = inject(Router);
  private readonly store = inject(EditorStore);
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  /** Os segmentos do lugar aberto (`['npcs', '2']`; vazio é a campanha). */
  private readonly place = computed(() => placeOf(this.url()), {
    equal: (a, b) => a.join('/') === b.join('/'),
  });
  /** A seção aberta, ou `null` na campanha e na prévia. */
  readonly section = computed(() => SECTIONS.find((s) => s.path === this.place()[0]) ?? null);
  /** A posição do item aberto, ou `null` quando é a página da seção. */
  readonly position = computed(() => {
    const text = this.place()[1] ?? '';
    return /^\d+$/.test(text) ? Number(text) : null;
  });
  readonly atCampaign = computed(() => this.place().length === 0);
  readonly atPreview = computed(() => this.place()[0] === 'previa');

  /** O editor à vista; na prévia, segue o de antes. */
  readonly part = linkedSignal<string, EditorPart>({
    source: () => this.place().join('/'),
    computation: (_, before) =>
      this.atPreview() ? (before?.value ?? 'mundo') : (this.section()?.part ?? 'mundo'),
  });
  /** Em tela estreita, uma coluna por vez: o índice, ou o que está aberto. A página de um grupo do Mundo é o índice. */
  readonly showingIndex = linkedSignal<string, boolean>({
    source: () => this.place().join('/'),
    computation: () => this.section()?.part === 'mundo' && this.position() === null,
  });

  /** Como se vê o Mundo: a lista (o índice) ou o mapa. Vale enquanto o editor está aberto. */
  readonly view = signal<'lista' | 'mapa'>('lista');
  /** O que o mapa mostra: segue o item aberto (um marco ou fato abre a trama); os que não estão nele não o mudam. */
  readonly layer = linkedSignal<string, MapLayer>({
    source: () => this.visit(),
    computation: (_, before) => {
      const kind = this.section()?.kind;
      return kind === 'beat' || kind === 'fact'
        ? 'trama'
        : kind === 'location' || kind === 'npc'
          ? 'locais'
          : (before?.value ?? 'locais');
    },
  });

  /** Muda quando o item na mesma posição passa a ser outro (remover, desfazer). */
  private readonly revision = signal(0);
  /** Identifica a visita ao item aberto: outro lugar, ou outro item no mesmo lugar. A ficha recomeça quando ela muda. */
  readonly visit = computed(() => `${this.place().join('/')}#${this.revision()}`);
  /** O pedido de foco à espera da ficha do item dele. */
  readonly focus = signal<FocusRequest | null>(null);
  /** O último lugar de cada editor, para voltar a ele ao trocar de aba. */
  private readonly last: Record<EditorPart, string[]> = { mundo: [], logica: ['regras'] };
  /** O que foi removido por último, e o aviso que oferece desfazê-lo. */
  private gone: { kind: ItemKind; position: number; notice: unknown } | null = null;

  constructor() {
    effect(() => {
      if (!this.atPreview()) {
        this.last[this.part()] = this.place();
      }
    });
  }

  /** Os comandos do `routerLink` para um lugar do editor desta campanha. */
  link(...segments: string[]): string[] {
    const campaignId = this.url().split(/[?#]/)[0]?.split('/')[2] ?? '';
    return ['/c', campaignId, 'roteiro', ...segments];
  }

  /** Os comandos do `routerLink` para um item. */
  itemLink(kind: ItemKind, position: number): string[] {
    return this.link(...pathOfItem(kind, position));
  }

  /** Conta os pedidos de mostrar a ficha: no mapa, em tela estreita, ela fica embaixo, e a página vai até ela. */
  readonly shown = signal(0);

  /** Mostra o que está aberto, saindo do índice: para o clique que leva ao lugar em que já se está. */
  showOpen(): void {
    this.showingIndex.set(false);
    this.shown.update((n) => n + 1);
  }

  /** Abre o item de um cartão do mapa. */
  openFromMap(kind: ItemKind, position: number): void {
    void this.router.navigate(this.itemLink(kind, position));
    this.showOpen();
  }

  /** Troca de editor e volta ao lugar em que a pessoa estava nele. */
  switchTo(part: EditorPart): void {
    if (part !== this.part() || this.atPreview()) {
      void this.router.navigate(this.lastLink(part));
    }
  }

  /** O último lugar de um editor; se o item de lá não existe mais, a página da seção. */
  lastLink(part: EditorPart = this.part()): string[] {
    const [path = '', position] = this.last[part];
    const section = SECTIONS.find((s) => s.path === path);
    const alive =
      position === undefined ||
      (section !== undefined && Number(position) < this.count(section.kind));
    return this.link(...(alive ? this.last[part] : [path]));
  }

  /** Cria um item, abre-o e pede o foco no nome dele. */
  create(kind: ItemKind): void {
    const position = this.store.add(kind);
    if (position !== null) {
      this.show(kind, position, 'name');
    }
  }

  /** Cria uma regra que dispara quando um recurso muda, e a abre. */
  createReaction(resource: Resource): void {
    const position = this.store.addReaction(resource);
    if (position !== null) {
      this.show('rule', position, 'name');
    }
  }

  /** Sobe (-1) ou desce (1) um item e segue com ele. */
  move(kind: ItemKind, position: number, delta: -1 | 1): void {
    const target = position + delta;
    if (target >= 0 && target < this.count(kind)) {
      this.store.moveIn(sectionOfKind(kind).list, position, delta);
      this.show(kind, target, delta < 0 ? 'up' : 'down', true);
    }
  }

  /** Remove um item (com desfazer) e abre o vizinho; sem nenhum, a página da seção. */
  remove(kind: ItemKind, position: number, id: string, message: string): void {
    this.store.remove(kind, id, message);
    this.gone = { kind, position, notice: this.store.removed() };
    const left = this.count(kind);
    if (left === 0) {
      this.focus.set({ target: 'title', kind, position: null });
      void this.router.navigate(this.link(sectionOfKind(kind).path), { replaceUrl: true });
    } else {
      this.show(kind, Math.min(position, left - 1), 'title', true);
    }
  }

  /** Desfaz a última remoção; se foi a de um item daqui, reabre-o. */
  undo(): void {
    const gone = this.gone?.notice === this.store.removed() ? this.gone : null;
    this.store.undoRemove();
    this.gone = null;
    if (gone) {
      this.show(gone.kind, gone.position, 'title');
    }
  }

  private show(kind: ItemKind, position: number, focus: FocusTarget, replaceUrl = false): void {
    this.revision.update((n) => n + 1);
    this.focus.set({ target: focus, kind, position });
    this.showOpen();
    void this.router.navigate(this.itemLink(kind, position), { replaceUrl });
  }

  private count(kind: ItemKind): number {
    return this.store.campaign()?.[sectionOfKind(kind).list].length ?? 0;
  }
}
