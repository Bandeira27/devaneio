import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import type { MyTable } from '@contract/api_responses';
import { queryTab } from '@shared/game/query-tab';
import {
  SEARCH_FROM,
  TABLE_TABS,
  TABLE_TAB_LABELS,
  defaultTab,
  matchesQuery,
  sealOf,
  tabOfPhase,
} from '@shared/game/table-status';
import { whenText } from '@shared/game/when';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvRecord } from '@shared/ui/record/record';
import { DvTabs, type TabItem } from '@shared/ui/tabs/tabs';

const TABS = TABLE_TABS.filter((tab) => tab !== 'archived');

/**
 * As mesas da conta, em tabs por status (Em jogo e Encerradas, cada uma com a contagem) e, a partir de `SEARCH_FROM`
 * mesas, com uma busca pelo nome da campanha que filtra as duas tabs. Cada linha traz o selo da fase (ou do desfecho:
 * vencida, perdida), o papel, "como {nome}" e quando; nomes repetidos mostram dia e hora exatos.
 *
 * Contrato: `tables` (já lidas, quem usa cuida de carregar, do erro e do vazio da conta) e a saída `opened`, com a mesa
 * a abrir. A tab escolhida mora na URL (`?aba=`); sem ela abre em Em jogo, ou em Encerradas se nada está em jogo (contado
 * sem a busca, para digitar não trocar de tab). Estados: tab vazia com texto, busca sem resultado dizendo o que foi
 * procurado e em que tab. Teclado e leitor de tela: `dv-tabs`, um campo de busca com rótulo e um botão por linha que
 * nomeia a mesa.
 */
@Component({
  selector: 'dv-my-tables',
  imports: [DvBadge, DvButton, DvField, DvIcon, DvInput, DvRecord, DvTabs],
  templateUrl: './my-tables-section.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MyTablesSection {
  readonly tables = input.required<readonly MyTable[]>();
  readonly opened = output<MyTable>();

  protected readonly query = signal('');
  protected readonly fieldValue = fieldValue;
  protected readonly seal = sealOf;
  protected readonly now = Date.now();

  protected readonly searchable = computed(() => this.tables().length >= SEARCH_FROM);

  /** As mesas que a busca deixa passar (todas, sem busca ou com poucas mesas). */
  private readonly shown = computed(() =>
    this.searchable()
      ? this.tables().filter((table) => matchesQuery(table.title, this.query()))
      : this.tables(),
  );

  private countsOf(tables: readonly MyTable[]): { live: number; ended: number } {
    const ended = tables.filter((table) => tabOfPhase(table.phase) === 'ended').length;
    return { live: tables.length - ended, ended };
  }

  protected readonly tab = queryTab(
    signal(TABS).asReadonly(),
    computed(() => defaultTab(this.countsOf(this.tables()))),
  );

  protected readonly tabItems = computed<TabItem[]>(() => {
    const counts = this.countsOf(this.shown());
    return TABS.map((id) => ({ id, label: TABLE_TAB_LABELS[id], count: counts[id] }));
  });

  protected readonly rows = computed(() =>
    this.shown().filter((table) => tabOfPhase(table.phase) === this.tab.value()),
  );

  /** Os nomes que aparecem em mais de uma mesa: essas linhas mostram dia e hora exatos. */
  protected readonly repeated = computed(() => {
    const seen = new Set<string>();
    const twice = new Set<string>();
    for (const table of this.tables()) {
      (seen.has(table.title) ? twice : seen).add(table.title);
    }
    return twice;
  });

  protected readonly emptyText = computed(() => {
    const tab = this.tab.value();
    if (this.searchable() && this.query().trim() !== '') {
      return `Nenhuma mesa de campanha com “${this.query().trim()}” em ${TABLE_TAB_LABELS[tab]}.`;
    }
    return tab === 'live'
      ? 'Nenhuma mesa em jogo. Abra uma das encerradas ou crie uma na campanha.'
      : 'Nenhuma mesa encerrada ainda.';
  });

  protected pick(id: string): void {
    this.tab.set(id === 'ended' ? 'ended' : 'live');
  }

  protected when(table: MyTable): string {
    return whenText(table.updated_at * 1000, this.now, this.repeated().has(table.title));
  }
}
