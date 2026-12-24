import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { entriesOf } from '@shared/game/campaign-index';
import { linksOf, type ItemRef, type LinkGroup } from '@shared/game/links';
import type { ItemKind } from '@shared/game/references';
import { DvButton } from '@shared/ui/button/button';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvIcon, type IconName } from '@shared/ui/icon/icon';
import { DvSelect, type SelectOption } from '@shared/ui/select/select';
import { EditorDesk } from '../../editor-desk';
import { sectionOfKind } from '../../editor-sections';
import { EditorStore } from '../../editor.store';

/** O que o seletor de cada grupo diz: ligar um item que já existe, no vocabulário daquele grupo. */
const JOIN_LABEL: Partial<Record<LinkGroup['id'], string>> = {
  here: 'Trazer um NPC para cá',
  ways: 'Ligar a um local que já existe',
  members: 'Trazer um NPC para a facção',
  before: 'Pôr depois de outro marco',
  after: 'Pôr outro marco depois deste',
  about: 'Ligar um fato sem assunto',
};

/**
 * O que se liga ao item aberto, em grupos: cada linha leva ao item, e os grupos que aceitam oferecem criar um já ligado ou
 * ligar um que existe, sem sair dali. Com `locked` (campanha só para ler) ficam só os links.
 *
 * Estados: grupo vazio que oferece algo diz "Nada ainda."; o que não oferece some. Teclado: links, seletor nativo e, ao
 * criar, um campo em que Enter confirma.
 */
@Component({
  selector: 'dv-item-links',
  imports: [DvButton, DvField, DvIcon, DvInput, DvSelect, RouterLink],
  templateUrl: './item-links.html',
  styleUrl: './item-links.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ItemLinks {
  readonly item = input.required<ItemRef>();
  readonly locked = input(false);

  protected readonly desk = inject(EditorDesk);
  private readonly store = inject(EditorStore);
  protected readonly fieldValue = fieldValue;
  /** O grupo em que se está criando, e o nome já digitado. */
  protected readonly adding = signal<LinkGroup['id'] | null>(null);
  protected readonly name = signal('');
  protected readonly groups = computed(() => {
    const campaign = this.store.campaign();
    if (campaign === null) {
      return [];
    }
    return linksOf(campaign, this.item()).map((group) => ({
      ...group,
      join: this.joinable(group),
      joinLabel: JOIN_LABEL[group.id] ?? '',
      one: group.adds ? sectionOfKind(group.adds).one : '',
    }));
  });

  protected icon(kind: ItemKind): IconName {
    return sectionOfKind(kind).icon;
  }

  /** Os itens que já existem e podem entrar no grupo; fato, só o que ainda não fala de ninguém. */
  private joinable(group: LinkGroup): SelectOption[] {
    const campaign = this.store.campaign();
    if (campaign === null || group.adds === undefined) {
      return [];
    }
    const self = this.item();
    // Um marco que já vem antes não pode também vir depois: seria uma roda que nunca começa.
    const linked = linksOf(campaign, self)
      .filter((g) => g.id === group.id || (group.adds === 'beat' && g.adds === 'beat'))
      .flatMap((g) => g.items.map((i) => i.id));
    return entriesOf(campaign, group.adds)
      .filter((e) => !linked.includes(e.id) && !(e.kind === self.kind && e.id === self.id))
      .filter((e) => e.kind !== 'fact' || campaign.facts[e.position]?.about === null)
      .map((e) => ({ value: e.id, label: e.label }));
  }

  protected join(group: LinkGroup, id: string): void {
    if (group.adds !== undefined && id !== '') {
      const other: ItemRef = { kind: group.adds, id };
      const [from, to] = group.reversed ? [other, this.item()] : [this.item(), other];
      this.store.link(from, to);
    }
  }

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly newName = viewChild<ElementRef<HTMLInputElement>>('newName');

  constructor() {
    effect(() => this.newName()?.nativeElement.focus()); // o nome aparece porque a pessoa pediu para criar
  }

  /** Fecha o nome e devolve o foco ao "Criar" do grupo. */
  protected close(group: LinkGroup): void {
    this.adding.set(null);
    afterNextRender(
      () =>
        this.host.nativeElement.querySelector<HTMLElement>(`[data-start="${group.id}"]`)?.focus(),
      { injector: this.injector },
    );
  }

  protected start(group: LinkGroup): void {
    this.name.set('');
    this.adding.set(group.id);
  }

  protected create(group: LinkGroup): void {
    const name = this.name().trim();
    if (group.adds !== undefined && name !== '') {
      this.store.addLinked(group.adds, name, this.item(), group.reversed);
      this.close(group);
    }
  }
}
