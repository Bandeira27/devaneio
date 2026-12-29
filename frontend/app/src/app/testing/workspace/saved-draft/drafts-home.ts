import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { ConfirmSheet } from '@shared/ui/confirm/confirm-sheet';
import { focusElement } from '@shared/ui/focus';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvRecord } from '@shared/ui/record/record';
import { Sheet } from '@shared/ui/sheet/sheet';
import { Toasts } from '@shared/ui/toast/toasts';
import { HomeStore } from '../../../features/home/home.store';
import { HomePage } from '../../../features/home/pages/home-page/home-page';

/** Quantos rascunhos aparecem antes de "Mostrar os outros". */
const MAX_SHOWN = 3;

/** Um rascunho na lista. */
export interface DraftRow {
  id: string;
  title: string;
  when: string;
  /** Nunca foi finalizada: apagar o rascunho apaga tudo. */
  isNew?: boolean;
  errors?: number;
  /** A campanha ganhou uma mesa: o rascunho segue numa cópia. */
  locked?: boolean;
}

/**
 * Protótipo (#199) da lista de rascunhos na tela inicial de verdade, antes das campanhas: continuar ou apagar cada um. Apagar pede
 * confirmação, num diálogo em tela larga e numa folha que sobe do pé no celular. Sem rascunhos, a seção não existe.
 */
@Component({
  selector: 'dv-demo-drafts-home',
  imports: [DvBadge, DvButton, DvIcon, DvRecord, HomePage, RouterLink],
  templateUrl: './drafts-home.html',
  styleUrl: './drafts-home.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DemoDraftsHome {
  readonly drafts = input<readonly DraftRow[]>([]);

  private readonly sheet = inject(Sheet);
  private readonly toasts = inject(Toasts);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly home = viewChild(HomePage, { read: HomeStore });
  private readonly section = viewChild<ElementRef<HTMLElement>>('section');
  protected readonly rows = linkedSignal(() => this.drafts());
  /** Mostra todos, e não só os mais recentes: as campanhas não podem descer para longe. */
  protected readonly all = signal(false);
  protected readonly shown = computed(() =>
    this.all() ? this.rows() : this.rows().slice(0, MAX_SHOWN),
  );
  protected readonly hidden = computed(() => this.rows().length - this.shown().length);

  constructor() {
    // A seção é daqui, mas mora dentro da tela de verdade, antes da grade das campanhas.
    afterRenderEffect(() => {
      this.home()?.state();
      const section = this.section()?.nativeElement;
      const grid = this.host.nativeElement.querySelector('dv-emblem')?.closest('ul');
      if (section && grid) {
        grid.before(section);
      }
    });
  }

  /** O botão some ao mostrar todos: o foco vai para o título da lista. */
  protected showAll(): void {
    this.all.set(true);
    const title = this.host.nativeElement.querySelector<HTMLElement>('#rascunhos-titulo');
    if (title) {
      focusElement(title);
    }
  }

  protected async erase(row: DraftRow): Promise<void> {
    const sure = await this.sheet.open<boolean>(ConfirmSheet, {
      label: 'Apagar rascunho',
      data: {
        title: 'Apagar rascunho?',
        text: row.isNew
          ? `“${row.title}” ainda não foi finalizada: apagar o rascunho apaga a campanha inteira, e não há como desfazer.`
          : `O que você mudou em “${row.title}” se perde, e não há como desfazer. A campanha finalizada continua como está.`,
        action: 'Apagar',
      },
    });
    if (sure !== true) {
      return;
    }
    this.rows.update((rows) => rows.filter((one) => one.id !== row.id));
    this.toasts.show({ message: 'Rascunho apagado.' });
    const root = this.host.nativeElement;
    const target = root.querySelector<HTMLElement>(
      this.rows().length > 0 ? '#rascunhos-titulo' : 'h1',
    );
    if (target) {
      focusElement(target);
    }
  }
}
