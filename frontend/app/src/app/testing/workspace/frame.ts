import { provideLocationMocks } from '@angular/common/testing';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnInit,
  computed,
  inject,
  input,
  output,
  afterNextRender,
  Injector,
  ViewEncapsulation,
  signal,
} from '@angular/core';
import { Router, provideRouter } from '@angular/router';
import type { StoryObj } from '@storybook/angular-vite';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvBrand } from '@shared/ui/brand/brand';
import { DvButton } from '@shared/ui/button/button';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvNotice } from '@shared/ui/notice/notice';
import { DvState } from '@shared/ui/state/state';
import { DvTabs } from '@shared/ui/tabs/tabs';
import { DvSidebar } from '../../layout/sidebar/sidebar';
import { buildSidebar, type SidebarModel } from '../../layout/sidebar/sidebar-nav';
import type { DESKTOP } from '../screen';
import { story } from '../story';
import { BROKEN, CROWDED, EMPTY, VALE } from './campaign';
import { Desk, GROUPS, type Entry, type Kind, type LogicKind, type WorldKind } from './desk';
import { DemoItem, DemoLinks } from './item';
import { DemoLogic } from './logic';
import { DemoMap } from './map';

const DATA = { vale: VALE, grande: CROWDED, vazia: EMPTY, erro: BROKEN };

/** O índice do editor: busca, grupos que recolhem com a contagem e "+" em cada um. */
@Component({
  selector: 'dv-demo-index',
  imports: [DvButton, DvField, DvIcon, DvInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dv-field label="Buscar na campanha">
      <input dvInput type="search" [value]="desk.query()" (input)="desk.query.set(text($event))" />
    </dv-field>
    <nav aria-label="Índice da campanha">
      @if (desk.part() === 'mundo' && desk.query() === '') {
        <button
          type="button"
          class="entry entry--root"
          [attr.aria-current]="desk.open().kind === 'campaign' ? 'true' : null"
          (click)="desk.show({ kind: 'campaign', id: desk.campaign().id })"
        >
          <dv-icon name="scroll" size="sm" />Campanha
        </button>
      }
      @for (group of groups(); track group.kind) {
        <section>
          <div class="head">
            <button
              type="button"
              class="head__toggle"
              [attr.aria-expanded]="group.open"
              (click)="toggle(group.kind)"
            >
              <dv-icon [name]="group.open ? 'down' : 'play'" size="sm" />
              <dv-icon [name]="group.icon" size="sm" /><span>{{ group.title }}</span>
              <span class="count">{{ group.total }}</span>
            </button>
            @if (!desk.locked() && desk.query() === '') {
              <button
                dvButton
                dvSize="sm"
                type="button"
                [attr.aria-label]="'Criar ' + group.one"
                (click)="add(group.kind)"
              >
                <dv-icon name="add" size="sm" />
              </button>
            }
          </div>
          @if (group.open) {
            @if (group.kind === 'npc' && group.total > 5 && desk.query() === '') {
              <button
                dvButton
                dvSize="sm"
                type="button"
                [attr.aria-pressed]="desk.byPlace()"
                (click)="desk.byPlace.set(!desk.byPlace())"
              >
                <dv-icon name="map" size="sm" />Agrupar por local
              </button>
            }
            @for (part of group.parts; track part.title) {
              @if (part.title) {
                <p class="place dv-note">{{ part.title }} ({{ part.items.length }})</p>
              }
              <ul>
                @for (item of part.items; track item.id) {
                  <li>
                    <button
                      type="button"
                      class="entry"
                      [attr.aria-current]="desk.isOpen(item) ? 'true' : null"
                      (click)="desk.show(item)"
                    >
                      <span class="entry__text">{{ item.label }}</span>
                      @if (broken(item)) {
                        <dv-icon name="danger" size="sm" />
                        <span class="dv-visually-hidden">com erro</span>
                      }
                    </button>
                  </li>
                }
              </ul>
            }
          }
        </section>
      } @empty {
        <p class="dv-note">Nada com “{{ desk.query() }}” no Mundo nem na Lógica.</p>
        <button dvButton dvSize="sm" type="button" (click)="desk.query.set('')">
          <dv-icon name="close" size="sm" />Limpar a busca
        </button>
      }
      @if (desk.part() === 'logica' && desk.query() === '') {
        <button
          type="button"
          class="entry entry--root"
          [attr.aria-current]="desk.open().kind === 'kit' ? 'true' : null"
          (click)="desk.show({ kind: 'kit', id: 'kit' })"
        >
          <dv-icon name="person" size="sm" />Kit inicial
        </button>
      }
    </nav>
  `,
  styles: `
    :host,
    nav,
    section {
      display: grid;
      align-content: start;
      gap: var(--dv-space-1);
      min-width: 0;
    }
    :host {
      gap: var(--dv-space-3);
    }
    ul {
      margin: 0;
      padding: 0 0 0 var(--dv-space-4);
      list-style: none;
    }
    .head {
      display: flex;
      align-items: center;
      gap: var(--dv-space-1);
    }
    .head__toggle,
    .entry {
      display: flex;
      flex: 1;
      align-items: center;
      gap: var(--dv-space-2);
      width: 100%;
      min-width: 0;
      min-height: var(--dv-control-height);
      padding: 0 var(--dv-space-2);
      border: 0;
      background: transparent;
      color: var(--dv-text);
      font: inherit;
      text-align: start;
      cursor: pointer;
    }
    .count,
    .head__toggle dv-icon {
      color: var(--dv-text-muted);
    }
    .count {
      margin-inline-start: auto;
      font-size: var(--dv-text-note);
    }
    .entry {
      border-inline-start: var(--dv-border-width-strong) solid transparent;
      color: var(--dv-text-muted);
    }
    .entry__text {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .entry dv-icon[name='danger'] {
      color: var(--dv-danger);
    }
    .entry[aria-current] {
      border-color: var(--dv-accent);
      background: var(--dv-surface-2);
      color: var(--dv-text);
    }
    .place {
      padding: var(--dv-space-2) 0 0 var(--dv-space-4);
    }
    [aria-pressed='true'] {
      box-shadow: var(--dv-frame-button-on-shadow);
    }
    @media (hover: hover) {
      .head__toggle:hover,
      .entry:hover {
        background: var(--dv-surface-hover);
        color: var(--dv-text);
      }
    }
    @media (pointer: coarse) {
      .head__toggle,
      .entry {
        min-height: var(--dv-touch);
      }
    }
  `,
})
class DemoIndex {
  protected readonly desk = inject(Desk);
  protected readonly text = fieldValue;
  /** Criou um item: o nome dele recebe o foco, pronto para ser trocado. */
  readonly created = output();
  /** Os grupos abertos à mão; o do item aberto e os da busca abrem sozinhos. */
  private readonly flipped = signal<ReadonlySet<Kind>>(new Set());

  protected readonly groups = computed(() => {
    const query = this.desk.query().trim().toLowerCase();
    // A busca é na campanha inteira: quem procura não precisa saber em que editor o item mora.
    const where = query === '' ? GROUPS[this.desk.part()] : [...GROUPS.mundo, ...GROUPS.logica];
    return where.flatMap((group) => {
      const all = this.desk.entries(group.kind);
      const items = all.filter((e) => e.label.toLowerCase().includes(query));
      if (query !== '' && items.length === 0) {
        return [];
      }
      const natural = this.desk.open().kind === group.kind || this.desk.part() === 'logica';
      const open = query !== '' || natural !== this.flipped().has(group.kind);
      return [{ ...group, total: items.length, open, parts: this.partsOf(group.kind, items) }];
    });
  });

  private partsOf(kind: Kind, items: Entry[]): { title: string; items: Entry[] }[] {
    if (kind !== 'npc' || !this.desk.byPlace() || this.desk.query() !== '') {
      return [{ title: '', items }];
    }
    const c = this.desk.campaign();
    const at = (id: string) => c.npcs.find((n) => n.id === id)?.location_id ?? null;
    return [
      ...c.locations.map((l) => ({ title: l.name, items: items.filter((e) => at(e.id) === l.id) })),
      { title: 'Sem local', items: items.filter((e) => at(e.id) === null) },
    ].filter((part) => part.items.length > 0);
  }

  protected toggle(kind: Kind): void {
    this.flipped.update((set) => {
      const next = new Set(set);
      if (!next.delete(kind)) {
        next.add(kind);
      }
      return next;
    });
  }

  protected add(kind: WorldKind | LogicKind): void {
    this.desk.show({ kind, id: this.desk.create(kind) });
    this.created.emit();
  }

  protected broken(item: Entry): boolean {
    return this.desk.problems().some((p) => p.ref.kind === item.kind && p.ref.id === item.id);
  }
}

/**
 * No toque, todo botão do editor tem 44 px, inclusive os compactos: aqui eles são os controles principais, e não ações
 * secundárias de um aviso. Sem encapsulamento, porque os botões estão espalhados pelos componentes do protótipo.
 */
@Component({
  selector: 'dv-demo-touch',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  template: '',
  styles: `
    dv-demo-touch {
      display: none;
    }
    @media (pointer: coarse) {
      .app__main .dv-button--sm {
        min-width: var(--dv-touch);
        min-height: var(--dv-touch);
      }
    }
  `,
})
class DemoTouch {}

/** A tela inteira do protótipo: a moldura do app com a barra recolhida, os dois editores e o que cada um mostra. */
@Component({
  selector: 'dv-demo-desk',
  imports: [
    DemoIndex,
    DemoItem,
    DemoLinks,
    DemoLogic,
    DemoMap,
    DemoTouch,
    DvBadge,
    DvBrand,
    DvButton,
    DvIcon,
    DvNotice,
    DvSidebar,
    DvState,
    DvTabs,
  ],
  providers: [Desk],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="app">
      <dv-demo-touch />
      <dv-sidebar class="app__side" [model]="sidebar" [collapsed]="collapsed()" />
      <div class="app__column">
        <header class="app__bar">
          <button
            dvButton
            type="button"
            [attr.aria-label]="collapsed() ? 'Abrir a barra lateral' : 'Recolher a barra lateral'"
            (click)="collapsed.set(!collapsed())"
          >
            <dv-icon name="panel" />
          </button>
          <span class="app__brand"><dv-brand [compact]="true" /></span>
        </header>
        <main class="app__main" [class]="'pane-' + desk.pane()">
          <header class="top">
            <h1 class="dv-title">{{ desk.campaign().title }}</h1>
            <div class="top__actions">
              @if (desk.locked()) {
                <dv-badge tone="warn" icon="warn">Só leitura</dv-badge>
                <button dvButton="primary" type="button" (click)="desk.locked.set(false)">
                  <dv-icon name="copy" size="sm" />Editar uma cópia
                </button>
              } @else {
                @if (desk.problems().length > 0) {
                  <dv-badge tone="danger" icon="danger">
                    {{
                      desk.problems().length === 1 ? '1 erro' : desk.problems().length + ' erros'
                    }}
                  </dv-badge>
                } @else {
                  <span role="status">
                    @if (desk.dirty()) {
                      <dv-badge tone="warn" icon="warn">Não gravado</dv-badge>
                    } @else {
                      <dv-badge tone="ok" icon="ok">Gravado</dv-badge>
                    }
                  </span>
                }
                <button dvButton type="button"><dv-icon name="eye" size="sm" />Prévia</button>
                <button
                  dvButton="primary"
                  type="button"
                  [dvBlocked]="desk.problems().length > 0"
                  (click)="desk.saved.set(desk.campaign())"
                  [attr.aria-describedby]="desk.problems().length > 0 ? 'por-que' : null"
                >
                  <dv-icon name="save" size="sm" />Gravar
                </button>
              }
            </div>
          </header>
          @if (desk.locked()) {
            <p class="dv-note">4 mesas usam esta campanha, por isso ela não pode ser regravada.</p>
          }
          @for (problem of desk.problems(); track problem.ref.id) {
            <dv-notice kind="error">
              <p id="por-que">{{ problem.where }}: {{ problem.message }}</p>
              <button dvButton dvSize="sm" type="button" (click)="desk.show(problem.ref)">
                <dv-icon name="go" size="sm" />Ir até lá
              </button>
            </dv-notice>
          }
          @if (desk.removed(); as gone) {
            <dv-notice class="gone">
              “{{ gone.label }}” removido.
              <button dvButton dvSize="sm" type="button" (click)="desk.undoRemove()">
                <dv-icon name="undo" size="sm" />Desfazer
              </button>
            </dv-notice>
          }
          <dv-tabs
            label="Editor"
            [tabs]="parts"
            [value]="desk.part()"
            (valueChange)="enter($event)"
          >
            @if (desk.part() === 'mundo') {
              <div class="views" role="group" aria-label="Como ver o mundo">
                <button
                  dvButton
                  dvSize="sm"
                  type="button"
                  [attr.aria-pressed]="desk.view() === 'lista'"
                  (click)="desk.view.set('lista')"
                >
                  <dv-icon name="menu" size="sm" />Lista
                </button>
                <button
                  dvButton
                  dvSize="sm"
                  type="button"
                  [attr.aria-pressed]="desk.view() === 'mapa'"
                  (click)="openMap()"
                >
                  <dv-icon name="map" size="sm" />Mapa
                </button>
              </div>
            }
            @if (desk.part() === 'mundo' && desk.view() === 'mapa') {
              <div class="cols cols--map">
                <dv-demo-map (created)="focusName()" (picked)="toTop()" />
                @if (exists()) {
                  <aside class="side" aria-label="Item escolhido no mapa">
                    <dv-demo-item />
                    <h2 class="dv-section">Ligações</h2>
                    <dv-demo-links />
                  </aside>
                }
              </div>
            } @else {
              <div
                class="cols"
                [class.cols--logic]="desk.part() === 'logica'"
                [class.cols--closed]="!desk.linksOpen()"
              >
                <dv-demo-index class="index" (created)="focusName()" />
                <section class="item" aria-label="Item aberto">
                  <button dvButton dvSize="sm" class="back" type="button" (click)="back()">
                    <dv-icon name="back" size="sm" />Índice
                  </button>
                  @if (!exists()) {
                    <dv-state>
                      {{
                        desk.part() === 'mundo'
                          ? 'Nada aberto. Escolha um item no índice, ou crie um com o +.'
                          : 'Ainda não há regras. Uma regra diz o que acontece sozinho: “quando o grupo chegar à cripta, todos ganham 1 de Estresse”.'
                      }}
                    </dv-state>
                    @if (desk.part() === 'logica') {
                      <button dvButton="primary" type="button" (click)="firstRule()">
                        <dv-icon name="add" size="sm" />Criar a primeira regra
                      </button>
                    }
                  } @else if (desk.part() === 'mundo') {
                    <dv-demo-item />
                  } @else {
                    <dv-demo-logic [writeAfter]="writeAfter()" [typed]="typed()" />
                  }
                </section>
                @if (desk.part() === 'mundo' && exists()) {
                  <aside class="links" aria-label="Ligações do item">
                    <button
                      type="button"
                      dvButton
                      dvSize="sm"
                      class="links__toggle"
                      [attr.aria-expanded]="desk.linksOpen()"
                      (click)="desk.linksOpen.set(!desk.linksOpen())"
                    >
                      Ligações<dv-icon [name]="desk.linksOpen() ? 'go' : 'back'" size="sm" />
                    </button>
                    @if (desk.linksOpen()) {
                      <dv-demo-links />
                    }
                  </aside>
                }
              </div>
            }
          </dv-tabs>
        </main>
      </div>
    </div>
  `,
  styles: `
    .app {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      min-height: 100dvh;
    }
    .app__side {
      display: none;
    }
    .app__column {
      min-width: 0;
    }
    .app__bar {
      position: sticky;
      top: 0;
      z-index: var(--dv-z-sticky);
      display: flex;
      align-items: center;
      gap: var(--dv-space-3);
      padding: var(--dv-space-3) var(--dv-gutter);
      border-bottom: var(--dv-border-width-strong) solid var(--dv-bronze-low);
      background: var(--dv-surface-0);
    }
    .app__main {
      display: grid;
      gap: var(--dv-space-3);
      padding: var(--dv-space-4) var(--dv-gutter) var(--dv-space-8);
    }
    .top,
    .top__actions,
    .views {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--dv-space-3);
    }
    .top {
      justify-content: space-between;
    }
    .gone {
      position: fixed;
      inset-inline: var(--dv-gutter);
      bottom: calc(var(--dv-touch) + var(--dv-space-8));
      z-index: var(--dv-z-float);
      max-width: var(--dv-measure-dialog);
      margin-inline: auto;
      box-shadow: var(--dv-shadow-float);
    }
    .views {
      gap: var(--dv-space-2);
      margin-bottom: var(--dv-space-4);
    }
    [aria-pressed='true'] {
      box-shadow: var(--dv-frame-button-on-shadow);
    }
    #por-que {
      margin: 0 0 var(--dv-space-2);
    }
    .cols {
      display: grid;
      gap: var(--dv-space-6);
    }
    .item,
    .side,
    .links {
      display: grid;
      align-content: start;
      justify-items: start;
      gap: var(--dv-space-4);
      min-width: 0;
    }
    .item > :not(.back, button),
    .side > *,
    .links > dv-demo-links {
      width: 100%;
    }
    .side {
      scroll-margin-top: var(--desk-top);
    }
    .links,
    .side {
      padding: var(--dv-space-3);
      background: var(--dv-surface-1);
    }
    /* Tela estreita: uma coluna por vez, e gravar fica preso no pé, ao alcance do polegar. */
    @media (max-width: 55.99rem) {
      .app__main {
        padding-bottom: calc(var(--dv-touch) + 4 * var(--dv-space-6));
      }
      .top__actions {
        position: fixed;
        inset-inline: 0;
        bottom: 0;
        z-index: var(--dv-z-sticky);
        flex-wrap: nowrap;
        justify-content: space-between;
        padding: var(--dv-space-2) var(--dv-gutter);
        padding-bottom: max(var(--dv-space-2), env(safe-area-inset-bottom));
        border-top: var(--dv-border-width-strong) solid var(--dv-bronze-low);
        background: var(--dv-surface-0);
      }
      .pane-index .item,
      .pane-index .links,
      .pane-item .index {
        display: none;
      }
    }
    @media (min-width: 56rem) {
      /* O título e o Gravar ficam presos sob o cabeçalho; o que mais se prende começa abaixo deles. */
      .app__main {
        --desk-top: calc(var(--dv-bar-height) + 4.25rem);
      }
      .top {
        position: sticky;
        top: var(--dv-bar-height);
        z-index: var(--dv-z-sticky);
        margin-top: calc(-1 * var(--dv-space-4));
        padding-block: var(--dv-space-3);
        background: var(--dv-surface-0);
      }
      .gone {
        bottom: var(--dv-space-6);
      }
      .app {
        grid-template-columns: auto minmax(0, 1fr);
      }
      .app__side {
        display: block;
        position: sticky;
        top: 0;
        height: 100dvh;
      }
      .app__brand,
      .back {
        display: none;
      }
      .cols {
        grid-template-columns: 15rem minmax(0, 1fr);
      }
      .links {
        grid-column: 2;
      }
      .cols--map {
        grid-template-columns: minmax(0, 1fr) 22rem;
      }
      .index {
        position: sticky;
        top: var(--desk-top);
        align-self: start;
        max-height: calc(100dvh - var(--desk-top) - var(--dv-space-3));
        overflow-y: auto;
      }
    }
    @media (min-width: 72rem) {
      .cols:not(.cols--logic, .cols--map) {
        grid-template-columns: 15rem minmax(0, 1fr) 17rem;
      }
      .cols--closed:not(.cols--logic, .cols--map) {
        grid-template-columns: 15rem minmax(0, 1fr) auto;
      }
      .links {
        grid-column: 3;
        align-self: start;
      }
    }
  `,
})
class DemoDesk implements OnInit {
  readonly data = input<keyof typeof DATA>('vale');
  readonly part = input<'mundo' | 'logica'>('mundo');
  readonly view = input<'lista' | 'mapa'>('lista');
  readonly layer = input<'locais' | 'trama'>('locais');
  /** O item aberto, como `tipo:id`. */
  readonly open = input('location:taverna');
  readonly pane = input<'index' | 'item'>('item');
  readonly query = input('');
  readonly advanced = input(false);
  readonly locked = input(false);
  readonly byPlace = input(false);
  readonly creating = input(false);
  /** No roteiro: a linha embaixo da qual a tela abre escrevendo, e o texto já digitado. */
  readonly writeAfter = input('');
  readonly typed = input('');

  protected readonly desk = inject(Desk);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly collapsed = signal(true);
  protected readonly parts = [
    { id: 'mundo', label: 'Mundo' },
    { id: 'logica', label: 'Lógica' },
  ];
  protected readonly sidebar = sidebarModel();
  protected readonly exists = computed(() =>
    this.desk.entries(this.desk.open().kind).some((e) => e.id === this.desk.open().id),
  );

  constructor() {
    void inject(Router).navigateByUrl('/c/vale/roteiro');
  }

  ngOnInit(): void {
    const [kind, id = ''] = this.open().split(':');
    this.desk.campaign.set(DATA[this.data()]);
    // A campanha nova nunca foi gravada: nasce com o aviso, e não com um "Gravado" que não é verdade.
    this.desk.saved.set(this.data() === 'vazia' ? { ...EMPTY } : DATA[this.data()]);
    this.desk.part.set(this.part());
    this.desk.view.set(this.view());
    this.desk.layer.set(this.layer());
    this.desk.open.set({ kind: kind as Kind, id });
    this.desk.pane.set(this.pane());
    this.desk.query.set(this.query());
    this.desk.advanced.set(this.advanced());
    this.desk.locked.set(this.locked());
    this.desk.byPlace.set(this.byPlace());
    this.desk.creating.set(this.creating() ? 'pick' : '');
  }

  protected back(): void {
    this.desk.pane.set('index');
  }

  /** Troca de editor pela aba: volta ao item em que a pessoa estava nele. */
  protected enter(part: string): void {
    const next = part as 'mundo' | 'logica';
    if (next !== this.desk.part()) {
      this.desk.switchTo(next);
      this.desk.query.set('');
      this.desk.pane.set('index');
    }
  }

  /** O nome do item que acabou de nascer, já selecionado: digitar troca o nome provisório. */
  protected focusName(): void {
    afterNextRender(
      () => {
        const name = this.host.nativeElement.querySelector<HTMLInputElement | HTMLTextAreaElement>(
          '.item [data-name], .cols--map .side [data-name]',
        );
        name?.focus();
        name?.select();
      },
      { injector: this.injector },
    );
  }

  /** A página pode estar rolada até o fim da ficha anterior: a nova começa do alto, com o mapa ainda à vista. */
  protected toTop(): void {
    const side = this.host.nativeElement.querySelector('.cols--map .side');
    if (side && side.getBoundingClientRect().top < 0) {
      side.scrollIntoView({ block: 'start' });
    }
  }

  protected firstRule(): void {
    this.desk.show({ kind: 'rule', id: this.desk.create('rule') });
    this.focusName();
  }

  protected openMap(): void {
    const kind = this.desk.open().kind;
    this.desk.layer.set(kind === 'beat' || kind === 'fact' ? 'trama' : 'locais');
    this.desk.view.set('mapa');
  }
}

/** A barra do app com o que sobra nela: visão geral, mesas e o editor. */
function sidebarModel(): SidebarModel {
  const base = buildSidebar({
    url: '/c/vale/roteiro',
    campaigns: [
      { id: 'vale', title: 'A Sombra do Vale' },
      { id: 'mar', title: 'Mar de Cinzas' },
    ],
    editorAvailable: true,
    latestTable: null,
    tableRole: () => null,
  });
  return {
    ...base,
    campaigns: base.campaigns.map((c) => ({
      ...c,
      groups: c.groups.slice(0, 1).map((g) => ({
        ...g,
        items: [
          ...g.items,
          {
            id: 'campaign:vale:editor',
            label: 'Editor',
            icon: 'scroll' as const,
            link: ['/c', 'vale', 'roteiro'],
            exact: false,
          },
        ],
      })),
    })),
  };
}

@Component({ selector: 'dv-demo-desk-blank', template: '' })
class Blank {}

/** Uma story do editor novo: os atributos do `dv-demo-desk` dizem em que estado a tela abre. */
export function desk(
  attributes: string,
  globals: typeof DESKTOP,
  play?: (canvas: HTMLElement) => Promise<void>,
): StoryObj {
  const base = story([DemoDesk], `<dv-demo-desk ${attributes} />`, {
    providers: [provideRouter([{ path: '**', component: Blank }]), provideLocationMocks()],
    ready: '.app__main',
  });
  return {
    ...base,
    parameters: { ...base.parameters, layout: 'fullscreen' },
    globals,
    ...(play
      ? { play: ({ canvasElement }: { canvasElement: HTMLElement }) => play(canvasElement) }
      : {}),
  };
}
