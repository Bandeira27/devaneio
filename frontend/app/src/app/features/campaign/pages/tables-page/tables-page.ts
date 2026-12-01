import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ArchivedTable, EditorTable } from '@contract/api_responses';
import {
  archivedLine,
  archivedMeta,
  tableLine,
  tableMeta,
  tableName,
  tablePhase,
} from '@shared/game/server-tables';
import { whenText } from '@shared/game/when';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { focusElement } from '@shared/ui/focus';
import { DvNotice } from '@shared/ui/notice/notice';
import { Toasts } from '@shared/ui/toast/toasts';
import { DvRecord } from '@shared/ui/record/record';
import { CampaignStore } from '../../campaign.store';
import { DvIcon } from '../../../../shared/ui/icon/icon';

/**
 * As mesas de uma campanha, como o servidor as conhece quando este aparelho o enxerga (continuar, abrir, esquecer neste
 * navegador com desfazer num toast, arquivar, ou assumir o lugar de anfitrião de uma que este navegador não conhece) e levar a criar uma mesa nova (a tela
 * própria, `NewTablePage`).
 */
@Component({
  selector: 'dv-campaign-tables-page',
  imports: [DvBadge, DvIcon, RouterLink, DvButton, DvNotice, DvRecord],
  providers: [CampaignStore],
  templateUrl: './tables-page.html',
  styleUrl: './tables-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TablesPage {
  /** O id da campanha, da rota `/c/:campaignId`. */
  readonly campaignId = input.required<string>();

  protected readonly store = inject(CampaignStore);
  private readonly toasts = inject(Toasts);
  private forgetToast: number | null = null;
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly line = (table: EditorTable): string => tableLine(table, Date.now());
  protected readonly archivedLine = (table: ArchivedTable): string =>
    archivedLine(table, Date.now());
  protected readonly name = tableName;
  protected readonly phase = tablePhase;
  protected readonly meta = (table: EditorTable, exact: boolean): string =>
    tableMeta(table, Date.now(), exact);
  protected readonly archivedMeta = (table: ArchivedTable, exact: boolean): string =>
    archivedMeta(table, Date.now(), exact);
  protected readonly when = (time: number, exact: boolean): string =>
    whenText(time, Date.now(), exact);

  /** Os nomes que aparecem mais de uma vez na lista de cima: essas linhas mostram o dia e a hora exatos para se distinguirem. */
  protected readonly repeated = computed(() =>
    repeatedNames([
      ...this.store.tables().map((table) => table.title),
      ...this.store.serverOnly().map((table) => tableName(table)),
    ]),
  );
  /** O mesmo, para as mesas arquivadas. */
  protected readonly repeatedArchived = computed(() =>
    repeatedNames(this.store.archivedList().map((table) => tableName(table))),
  );

  constructor() {
    effect(() => this.store.campaignId.set(this.campaignId()));
    inject(DestroyRef).onDestroy(() => {
      if (this.forgetToast !== null) {
        this.toasts.close(this.forgetToast, 'dismissed');
      }
    });
  }

  /**
   * Esquece a mesa e oferece desfazer num toast (que leva o foco à ação, porque o botão clicado some junto com a linha).
   * O toast não fica depois que a tela sai: o desfazer guardado vive no store desta tela.
   */
  protected forget(tableId: string): void {
    const title = this.store.forget(tableId);
    if (title === null) {
      return;
    }
    this.forgetToast = this.toasts.show({
      key: 'forget',
      message: `Mesa “${title}” esquecida neste navegador.`,
      action: { label: 'Desfazer', run: () => this.restore(tableId) },
      focus: true,
      onClose: (reason) => {
        if (reason !== 'action') {
          this.store.settleForget(tableId);
        }
      },
    });
  }

  /** Arquiva a mesa; a linha vai para “Mesas arquivadas”, então o foco vai à ação dela lá (ou ao título). */
  protected async archive(tableId: string): Promise<void> {
    if (await this.store.archive(tableId)) {
      this.focusLater(`[data-table-id="${tableId}"] .saved__history`, 'h1');
    }
  }

  /** Restaura uma mesa arquivada; ela reaparece na lista de cima, então o foco vai à ação dela (ou ao título). */
  protected async restoreArchived(tableId: string): Promise<void> {
    if (await this.store.restoreArchived(tableId)) {
      this.focusLater(
        `[data-table-id="${tableId}"] .saved__link, [data-table-id="${tableId}"] .saved__assume`,
        'h1',
      );
    }
  }

  /** Apaga de vez uma mesa arquivada (depois de confirmar); o foco vai à próxima arquivada, ou ao título. */
  protected async purge(table: ArchivedTable): Promise<void> {
    if (await this.store.purge(table)) {
      this.focusLater('.saved__history', 'h1');
    }
  }

  /** Desfaz o esquecer: a mesa volta para a lista e o foco vai à ação dela. */
  private restore(tableId: string): void {
    this.store.restore(tableId);
    this.focusLater(`[data-table-id="${tableId}"] .saved__link`, '.saved__link');
  }

  /** Depois de renderizar, foca o primeiro elemento de `selector`; sem ele, o `fallback` (um título leva `tabindex`). */
  private focusLater(selector: string, fallback?: string): void {
    afterNextRender(
      () => {
        const root = this.host.nativeElement;
        const target = root.querySelector<HTMLElement>(selector);
        if (target) {
          target.focus();
        } else if (fallback) {
          const heading = root.querySelector<HTMLElement>(fallback);
          if (heading) {
            focusElement(heading);
          }
        }
      },
      { injector: this.injector },
    );
  }
}

/** Os nomes que se repetem em `names`. */
function repeatedNames(names: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const name of names) {
    (seen.has(name) ? repeated : seen).add(name);
  }
  return repeated;
}
