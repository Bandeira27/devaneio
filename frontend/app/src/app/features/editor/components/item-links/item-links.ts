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
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { linkable, linksOf, type ItemRef, type LinkGroup } from '@shared/game/links';
import type { ItemKind } from '@shared/game/references';
import type { ItemEntry } from '@shared/game/campaign-index';
import { plain } from '@shared/game/plain';
import { DvSuggest, type SuggestOption } from '@shared/ui/suggest/suggest';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon, type IconName } from '@shared/ui/icon/icon';
import { EditorDesk } from '../../editor-desk';
import { sectionOfKind } from '../../editor-sections';
import { EditorStore } from '../../editor.store';

/** Quantos itens um grupo mostra antes de "Mostrar mais". */
const FIRST = 5;
/** Quantos itens que já existem o campo de ligar sugere. */
const SUGGESTED = 6;

/** O que se escolhe no campo de ligar: um item que existe, pelo id, ou o nome de um novo. */
type Choice = { id: string } | { name: string };

/**
 * O que se liga ao item aberto, em grupos com a contagem: cada linha leva ao item e tem um × que a desliga, com desfazer. O "+"
 * do grupo abre um campo que busca entre os itens que existem ou cria um já ligado, sem sair dali. Com `locked` (campanha só
 * para ler) ficam só os links.
 *
 * Conteúdo que cresce: um grupo mostra os 5 primeiros e "Mostrar mais"; aberto, a lista rola dentro de um teto. Grupo vazio é
 * só o título com o "+"; o que não oferece ligar some. Foco: depois de ligar, criar ou desistir, volta ao "+" do grupo; depois
 * de desligar, ao × que ocupou o lugar.
 */
@Component({
  selector: 'dv-item-links',
  imports: [DvButton, DvIcon, DvSuggest, DvTooltip, RouterLink],
  templateUrl: './item-links.html',
  styleUrl: './item-links.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ItemLinks {
  readonly item = input.required<ItemRef>();
  readonly locked = input(false);

  protected readonly desk = inject(EditorDesk);
  private readonly store = inject(EditorStore);
  /** O grupo em que se está ligando, e os que se mostram inteiros. */
  protected readonly adding = signal<LinkGroup['id'] | null>(null);
  private readonly expanded = signal<ReadonlySet<LinkGroup['id']>>(new Set());
  protected readonly groups = computed(() => {
    const campaign = this.store.campaign();
    if (campaign === null) {
      return [];
    }
    return linksOf(campaign, this.item()).map((group) => {
      const long = group.items.length > FIRST + 1; // esconder um só gastaria a mesma linha
      const whole = this.expanded().has(group.id);
      const free = linkable(campaign, this.item(), group);
      return {
        ...group,
        whole,
        shown: whole || !long ? group.items : group.items.slice(0, FIRST),
        more: long ? group.items.length - FIRST : 0,
        one: group.adds ? sectionOfKind(group.adds).one : '',
        suggest: (query: string) => suggestions(free, query),
      };
    });
  });

  protected toggle(id: LinkGroup['id']): void {
    this.expanded.update((now) => {
      const next = new Set(now);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }

  protected icon(kind: ItemKind): IconName {
    return sectionOfKind(kind).icon;
  }

  /** Liga o item escolhido, ou cria um com o nome escrito, já ligado. */
  protected choose(group: LinkGroup, choice: Choice): void {
    if (group.adds === undefined) {
      return;
    }
    if ('name' in choice) {
      this.store.addLinked(group.adds, choice.name, this.item(), group.reversed);
    } else {
      const other: ItemRef = { kind: group.adds, id: choice.id };
      const [from, to] = group.reversed ? [other, this.item()] : [this.item(), other];
      this.store.link(from, to);
    }
    this.close(group, true);
  }

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly view = inject(ChangeDetectorRef);

  /** Fecha o campo; pelo teclado, ou depois de ligar, o foco volta ao "+" do grupo. */
  protected close(group: LinkGroup, focus: boolean): void {
    this.adding.set(null);
    if (focus) {
      afterNextRender(
        () =>
          this.host.nativeElement.querySelector<HTMLElement>(`[data-start="${group.id}"]`)?.focus(),
        { injector: this.injector },
      );
    }
  }

  /** Desliga um item do grupo; o foco vai ao "Desligar" que ocupou o lugar, ou ao "+" do grupo. */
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

  /** Desenha e foca o campo já: esperar o próximo quadro perderia as letras de quem digita logo depois de pedir. */
  protected start(group: LinkGroup): void {
    this.adding.set(group.id);
    this.view.detectChanges();
    this.host.nativeElement.querySelector<HTMLElement>('dv-suggest input')?.focus();
  }
}

/** Os itens que casam com o que se escreveu (os que começam por ele primeiro) e, no fim, criar um com esse nome. */
function suggestions(free: readonly ItemEntry[], query: string): SuggestOption<Choice>[] {
  const name = query.trim();
  const wanted = plain(name);
  const found = free.filter((e) => plain(e.label).includes(wanted));
  const starts = (e: ItemEntry): boolean => plain(e.label).startsWith(wanted);
  const ordered = [...found.filter(starts), ...found.filter((e) => !starts(e))];
  return [
    ...ordered
      .slice(0, SUGGESTED)
      .map((e) => ({ label: e.label, reason: '', value: { id: e.id } })),
    ...(name === '' ? [] : [{ label: `Criar “${name}”`, reason: '', value: { name } }]),
  ];
}
