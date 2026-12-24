import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  ChangeDetectorRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { linkable, linksOf, type ItemRef, type LinkGroup } from '@shared/game/links';
import type { ItemKind } from '@shared/game/references';
import type { ItemEntry } from '@shared/game/campaign-index';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';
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
 * ligar um que existe, sem sair dali; o × de cada linha a desliga, com desfazer. Com `locked` (campanha só para ler) ficam só os links.
 *
 * Estados: grupo vazio que oferece algo diz "Nada ainda."; o que não oferece some. Teclado: links, seletor nativo e, ao
 * criar, um campo em que Enter confirma.
 */
@Component({
  selector: 'dv-item-links',
  imports: [DvButton, DvField, DvIcon, DvInput, DvSelect, RouterLink, DvTooltip],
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
      join: linkable(campaign, this.item(), group).map((e): SelectOption => ({
        value: e.id,
        label: e.label,
      })),
      joinLabel: JOIN_LABEL[group.id] ?? '',
      one: group.adds ? sectionOfKind(group.adds).one : '',
    }));
  });

  protected icon(kind: ItemKind): IconName {
    return sectionOfKind(kind).icon;
  }

  protected link(group: LinkGroup, id: string): void {
    if (group.adds !== undefined && id !== '') {
      const other: ItemRef = { kind: group.adds, id };
      const [from, to] = group.reversed ? [other, this.item()] : [this.item(), other];
      this.store.link(from, to);
    }
  }

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly newName = viewChild<ElementRef<HTMLInputElement>>('newName');

  private readonly view = inject(ChangeDetectorRef);

  /** Desenha e foca o nome já: esperar o próximo quadro perderia as letras de quem digita logo depois de pedir. */
  private focusName(): void {
    this.view.detectChanges();
    this.newName()?.nativeElement.focus();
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

  /** Desliga um item do grupo; o foco vai ao "Desligar" que ocupou o lugar, ou ao "Criar" do grupo. */
  protected unlink(group: LinkGroup, other: ItemEntry): void {
    const index = group.items.indexOf(other);
    this.store.unlink(
      this.item(),
      group.id,
      other,
      `“${other.label}” saiu de “${group.title}”. Os dois itens continuam na campanha.`,
    );
    afterNextRender(
      () => {
        const root = this.host.nativeElement;
        const rows = root.querySelectorAll<HTMLElement>(`[data-group="${group.id}"] .row__unlink`);
        const target =
          rows[Math.min(index, rows.length - 1)] ??
          root.querySelector<HTMLElement>(`[data-start="${group.id}"]`) ??
          root.querySelector<HTMLElement>('a, button');
        target?.focus();
      },
      { injector: this.injector },
    );
  }

  protected start(group: LinkGroup): void {
    this.name.set('');
    this.adding.set(group.id);
    this.focusName();
  }

  protected create(group: LinkGroup): void {
    const name = this.name().trim();
    if (group.adds !== undefined && name !== '') {
      this.store.addLinked(group.adds, name, this.item(), group.reversed);
      this.close(group);
    }
  }
}
