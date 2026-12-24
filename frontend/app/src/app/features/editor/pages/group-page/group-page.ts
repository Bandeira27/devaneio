import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { DvButton } from '@shared/ui/button/button';
import { DvState } from '@shared/ui/state/state';
import { DvIcon } from '@shared/ui/icon/icon';
import type { ItemKind } from '@shared/game/references';
import { EditorDesk } from '../../editor-desk';
import { sectionOfKind } from '../../editor-sections';
import { focusTitle } from '../../focus-title';
import { EditorStore } from '../../editor.store';

/**
 * A página de um grupo do Mundo (`roteiro/npcs`), sem item aberto: para que serve, quantos há e criar um. Em tela
 * estreita ela cede o lugar ao índice, que mostra o grupo aberto.
 */
@Component({
  selector: 'dv-group-page',
  imports: [DvButton, DvIcon, DvState],
  templateUrl: './group-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'dv-stack' },
})
export class GroupPage {
  /** O tipo de item, dito pela rota. */
  readonly kind = input.required<ItemKind>();

  protected readonly desk = inject(EditorDesk);
  protected readonly store = inject(EditorStore);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  constructor() {
    focusTitle(this.kind, this.heading);
  }

  protected readonly section = computed(() => sectionOfKind(this.kind()));
  protected readonly count = computed(
    () => this.store.campaign()?.[this.section().list].length ?? 0,
  );
  protected readonly full = computed(() => this.count() >= (this.section().max ?? Infinity));
}
