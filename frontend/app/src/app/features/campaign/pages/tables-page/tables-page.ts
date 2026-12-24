import { NgTemplateOutlet } from '@angular/common';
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
  signal,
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
import {
  TABLE_TABS,
  TABLE_TAB_LABELS,
  defaultTab,
  tabOfPhase,
  type TableTab,
} from '@shared/game/table-status';
import { whenText } from '@shared/game/when';
import { DvState } from '@shared/ui/state/state';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { focusElement } from '@shared/ui/focus';
import { DvNotice } from '@shared/ui/notice/notice';
import { DvTabs, type TabItem } from '@shared/ui/tabs/tabs';
import { Toasts } from '@shared/ui/toast/toasts';
import { DvRecord } from '@shared/ui/record/record';
import { queryTab } from '@shared/game/query-tab';
import { CampaignStore } from '../../campaign.store';
import { DvIcon } from '../../../../shared/ui/icon/icon';

/**
 * As mesas de uma campanha, como o servidor as conhece quando este aparelho o enxerga (continuar, abrir, esquecer neste
 * navegador com desfazer num toast, arquivar, ou assumir o lugar de anfitrião de uma que este navegador não conhece) e levar a criar uma mesa nova (a tela
 * própria, `NewTablePage`).
 *
 * Com o servidor à vista, a lista se divide em tabs por status (Em jogo, Encerradas, Arquivadas), cada uma com a
 * contagem; a tab fica na URL (`?aba=encerradas`) e abre em Em jogo, ou em Encerradas se não há nenhuma em jogo. Sem o
 * servidor não há fase para dividir, e a lista é uma só. Estados: tab vazia com texto, sem mesa nenhuma com a explicação
 * do que é uma mesa. Depois de arquivar, restaurar ou apagar, o foco vai à tab escolhida, porque a linha sai da lista.
 */
@Component({
  selector: 'dv-campaign-tables-page',
  imports: [
    DvState,
    DvBadge,
    DvIcon,
    NgTemplateOutlet,
    RouterLink,
    DvButton,
    DvNotice,
    DvRecord,
    DvTabs,
  ],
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

  /** A tab escolhida, que mora na URL; sem `?aba=` vale a de partida. */
  protected readonly tab = queryTab(
    signal(TABLE_TABS).asReadonly(),
    computed(() => defaultTab(this.store.counts())),
  );
  /** As mesas da tab aberta, quando ela é Em jogo ou Encerradas (as arquivadas têm a lista delas). */
  protected readonly openGroup = computed(() => {
    const tab = this.tab.value();
    return this.store.byTab()[tab === 'ended' ? 'ended' : 'live'];
  });
  protected readonly tabItems = computed<TabItem[]>(() => {
    const counts = this.store.counts();
    return TABLE_TABS.map((id) => ({
      id,
      label: TABLE_TAB_LABELS[id],
      count: counts[id],
    }));
  });
  protected readonly total = computed(() => {
    const counts = this.store.counts();
    return counts.live + counts.ended + counts.archived;
  });
  protected readonly emptyText = computed(() => {
    const texts: Record<TableTab, string> = {
      live: 'Nenhuma mesa em jogo. Crie uma ou abra uma das encerradas.',
      ended: 'Nenhuma mesa encerrada ainda.',
      archived: 'Nenhuma mesa arquivada.',
    };
    return texts[this.tab.value()];
  });

  constructor() {
    effect(() => this.store.campaignId.set(this.campaignId()));
    inject(DestroyRef).onDestroy(() => {
      if (this.forgetToast !== null) {
        this.toasts.close(this.forgetToast, 'dismissed');
      }
    });
  }

  /** A tab que a pessoa escolheu (a URL guarda o nome dela). */
  protected pick(id: string): void {
    const tab = TABLE_TABS.find((candidate) => candidate === id);
    if (tab !== undefined) {
      this.tab.set(tab);
    }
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

  /** Arquiva a mesa; a linha sai da lista, então o foco vai à tab escolhida. */
  protected async archive(tableId: string): Promise<void> {
    if (await this.store.archive(tableId)) {
      this.focusLater(SELECTED_TAB, SELECTED_TAB);
    }
  }

  /** Restaura uma mesa arquivada; ela reaparece na aba da fase dela (a página vai para lá), então o foco vai à ação dela (ou ao título). */
  protected async restoreArchived(tableId: string): Promise<void> {
    if (await this.store.restoreArchived(tableId)) {
      const restored = this.store.serverTable(tableId);
      if (restored !== null) {
        await this.tab.set(tabOfPhase(restored.phase)); // a aba Arquivadas esvazia: a mesa vai para a aba da fase dela
      }
      this.focusLater(
        `[data-table-id="${tableId}"] .saved__link, [data-table-id="${tableId}"] .saved__assume`,
        SELECTED_TAB,
      );
    }
  }

  /** Apaga de vez uma mesa arquivada (depois de confirmar); o foco vai à próxima arquivada, ou ao título. */
  protected async purge(table: ArchivedTable): Promise<void> {
    if (await this.store.purge(table)) {
      this.focusLater('.saved__history', SELECTED_TAB);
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

/** A tab escolhida, para onde o foco vai quando a linha que o tinha sai da lista. */
const SELECTED_TAB = '[role="tab"][aria-selected="true"]';

/** Os nomes que se repetem em `names`. */
function repeatedNames(names: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const name of names) {
    (seen.has(name) ? repeated : seen).add(name);
  }
  return repeated;
}
