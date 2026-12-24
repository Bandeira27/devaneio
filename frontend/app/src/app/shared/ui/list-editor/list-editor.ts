import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  TemplateRef,
  afterNextRender,
  booleanAttribute,
  computed,
  contentChild,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { DvButton } from '../button/button';
import { DvDisclosure } from '../disclosure/disclosure';
import { DvState } from '../state/state';
import { DvIcon } from '../icon/icon';
import { focusElement, isFocusFree } from '../focus';

/** O que o template de um item recebe: o item e a posição dele. */
export interface ListItemContext<T> {
  $implicit: T;
  index: number;
}

/** Um pedido de mover o item de uma posição para cima (`-1`) ou para baixo (`1`). */
export interface ListMove {
  index: number;
  delta: -1 | 1;
}

/**
 * Lista editável de itens (locais, NPCs, facções, marcos...): cada item é um bloco recolhido com o nome dele e, aberto,
 * o formulário que o pai projeta em `<ng-template>` (com o item e a posição). Acrescentar, subir, descer e remover são
 * botões com o nome do item no rótulo; o componente só avisa (`add`, `move`, `remove`) e quem tem a lista a muda e
 * decide se confirma. O item acrescentado abre sozinho; depois de uma remoção o foco vai ao botão de acrescentar, para
 * não se perder. Sem itens, mostra `empty`.
 */
@Component({
  selector: 'dv-list-editor',
  imports: [NgTemplateOutlet, DvButton, DvDisclosure, DvIcon, DvState],
  templateUrl: './list-editor.html',
  styleUrl: './list-editor.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DvListEditor<T> {
  /** Os itens, na ordem. */
  readonly items = input.required<readonly T[]>();
  /** O nome de um item para o botão e o título (o pai o monta, por exemplo, com o nome do local). */
  readonly nameOf = input.required<(item: T, index: number) => string>();
  /** Como se chama um item novo no botão ("local" dá "Acrescentar local"). */
  readonly noun = input.required<string>();
  /** O que mostrar sem itens. */
  readonly empty = input('Nada por aqui ainda.');
  /** A lista é a seção inteira: sem itens, o vazio é o baú, com o botão embaixo, no centro. */
  readonly chest = input(false, { transform: booleanAttribute });
  /** O máximo de itens, quando a lista tem teto: no teto o botão de acrescentar bloqueia e diz o motivo. */
  readonly max = input<number | null>(null);
  protected readonly full = computed(() => {
    const max = this.max();
    return max !== null && this.items().length >= max;
  });
  readonly add = output();
  readonly remove = output<number>();
  readonly move = output<ListMove>();

  protected readonly template = contentChild.required<TemplateRef<ListItemContext<T>>>(TemplateRef);
  private readonly addButton = viewChild<ElementRef<HTMLElement>>('addButton');
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly opened = signal<ReadonlySet<number>>(new Set());
  private count = -1;

  constructor() {
    effect(() => {
      const length = this.items().length;
      const previous = this.count;
      this.count = length;
      if (previous < 0) {
        return;
      }
      if (length > previous) {
        this.opened.set(new Set([length - 1])); // o item novo abre sozinho, os outros ficam como estavam
        this.focusNew(length - 1);
      } else if (length < previous) {
        this.focusAfterRender(() => this.addButton()?.nativeElement);
      }
    });
  }

  /** Um item foi para outro lugar: o bloco aberto o acompanha, e o foco vai ao mesmo botão do item, na posição nova. */
  protected moved(index: number, delta: -1 | 1): void {
    const target = index + delta;
    const next = new Set(this.opened());
    const [a, b] = [next.has(index), next.has(target)];
    next.delete(index);
    next.delete(target);
    if (a) {
      next.add(target);
    }
    if (b) {
      next.add(index);
    }
    this.opened.set(next);
    this.move.emit({ index, delta });
    const act = delta === -1 ? 'up' : 'down';
    this.focusAfterRender(() =>
      this.itemEl(target)?.querySelector<HTMLElement>(`[data-act="${act}"]`),
    );
  }

  /** Um item saiu da lista: os blocos abertos depois dele sobem uma posição. */
  protected removed(index: number): void {
    const next = new Set<number>();
    for (const i of this.opened()) {
      if (i < index) {
        next.add(i);
      } else if (i > index) {
        next.add(i - 1);
      }
    }
    this.opened.set(next);
    this.remove.emit(index);
  }

  protected position(index: number): string {
    return `${index + 1} de ${this.items().length}`;
  }

  private itemEl(index: number): HTMLElement | null {
    return this.host.nativeElement.querySelectorAll<HTMLElement>('li.item')[index] ?? null;
  }

  /**
   * O foco vai ao primeiro campo do item novo, já selecionado: digitar troca o nome provisório. Só não vai se a pessoa
   * está noutro campo (o item chegou por outro caminho); no botão de acrescentar ela acabou de pedir por isto.
   */
  private focusNew(index: number): void {
    afterNextRender(
      () => {
        const field = this.itemEl(index)?.querySelector<HTMLElement>('input, textarea, select');
        if (
          field &&
          (isFocusFree() || document.activeElement === this.addButton()?.nativeElement)
        ) {
          field.focus();
          if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
            field.select();
          }
        }
      },
      { injector: this.injector },
    );
  }

  private focusAfterRender(target: () => HTMLElement | null | undefined): void {
    afterNextRender(
      () => {
        const el = target();
        if (el && isFocusFree()) {
          focusElement(el);
        }
      },
      { injector: this.injector },
    );
  }

  protected isOpen(index: number): boolean {
    return this.opened().has(index);
  }

  protected setOpen(index: number, open: boolean): void {
    const next = new Set(this.opened());
    if (open) {
      next.add(index);
    } else {
      next.delete(index);
    }
    this.opened.set(next);
  }

  protected context(item: T, index: number): ListItemContext<T> {
    return { $implicit: item, index };
  }
}
