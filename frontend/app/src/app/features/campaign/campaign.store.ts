import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import type { ArchivedTable, EditorTable } from '@contract/api_responses';
import { CampaignCatalog } from '@core/catalog/campaign-catalog';
import { SessionStore, type StoredTable } from '@core/session/session-store';
import { ServerTables } from '@core/tables/server-tables';
import { TableActionRunner } from '@core/tables/table-action-runner';
import {
  ARCHIVE_TABLE_CONFIRM,
  ASSUME_HOST_CONFIRM,
  archivedLine,
  purgeConfirm,
} from '@shared/game/server-tables';
import { ConfirmSheet } from '@shared/ui/confirm/confirm-sheet';
import { Sheet } from '@shared/ui/sheet/sheet';
import { Toasts } from '@shared/ui/toast/toasts';
import { tabOfPhase, type TableTab } from '@shared/game/table-status';
import { HistorySheet } from './components/history-sheet/history-sheet';

/** Uma mesa guardada neste aparelho, com o id dela. */
export type SavedTable = StoredTable & { tableId: string };

/**
 * O que as páginas de uma campanha sabem: a campanha, as mesas dela (as que o servidor conhece, quando este aparelho o
 * enxerga, e as guardadas neste navegador), esquecer uma (com desfazer por alguns segundos),
 * arquivá-la (e restaurá-la, ver o histórico ou apagá-la de vez) ou assumir o lugar de anfitrião de uma que este navegador não conhece. Quem fornece é a página; `campaignId` vem da rota.
 */
@Injectable()
export class CampaignStore {
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly catalog = inject(CampaignCatalog);
  private readonly serverTables = inject(ServerTables);
  private readonly sheet = inject(Sheet);
  private readonly toasts = inject(Toasts);

  readonly campaignId = signal('');
  readonly campaign = computed(() => this.catalog.find(this.campaignId()));

  /**
   * As mesas desta campanha **no servidor**; `null` até a resposta, ou se este aparelho não enxerga o servidor assim (de
   * fora da máquina dele, ou sem o editor). Com a lista, quem manda é o servidor; sem ela, só o navegador.
   */
  readonly serverList = signal<EditorTable[] | null>(null);

  /** As mesas arquivadas desta campanha no servidor (vazia até a resposta ou se este aparelho não o enxerga). */
  readonly archivedList = signal<ArchivedTable[]>([]);

  /**
   * As mesas que este navegador conhece, da mais recente para a mais antiga. As guardadas antes de o app anotar a campanha
   * só têm o título e casam por ele até serem abertas de novo. Com a lista do servidor, some a que o servidor não tem mais.
   */
  readonly tables = computed<SavedTable[]>(() => {
    const id = this.campaignId();
    const title = this.campaign()?.title;
    const onServer = this.serverList()?.map((table) => table.table_id);
    return this.session
      .list()
      .filter(
        (table) =>
          table.campaignId === id || (table.campaignId === undefined && table.title === title),
      )
      .filter((table) => onServer === undefined || onServer.includes(table.tableId));
  });

  /** As mesas que o servidor tem e este navegador não conhece (sem o token, não dá para abri-las: só assumir ou arquivar). */
  readonly serverOnly = computed<EditorTable[]>(() => {
    const known = new Set(this.session.list().map((table) => table.tableId));
    return (this.serverList() ?? []).filter((table) => !known.has(table.table_id));
  });

  /** O que o servidor diz da mesa de um navegador (fase, desfecho, jogadores), por id; vazio sem o servidor. */
  private readonly serverById = computed(
    () => new Map((this.serverList() ?? []).map((table) => [table.table_id, table])),
  );

  /** A mesa do servidor por trás de uma guardada neste navegador, ou `null` sem o servidor. */
  serverTable(tableId: string): EditorTable | null {
    return this.serverById().get(tableId) ?? null;
  }

  /**
   * Se a lista se divide em tabs: só com o servidor à vista (sem ele não há fase) e com alguma mesa para dividir; sem
   * mesa nenhuma a página explica o que é uma mesa.
   */
  readonly tabbed = computed(
    () =>
      this.serverList() !== null &&
      this.tables().length + this.serverOnly().length + this.archivedList().length > 0,
  );

  /** As mesas de cada tab (Em jogo e Encerradas): as guardadas neste navegador e as que só o servidor tem. */
  readonly byTab = computed<
    Record<'live' | 'ended', { saved: SavedTable[]; serverOnly: EditorTable[] }>
  >(() => {
    const inTab = (tab: TableTab, tableId: string): boolean => {
      const info = this.serverTable(tableId);
      return info !== null && tabOfPhase(info.phase) === tab;
    };
    return {
      live: {
        saved: this.tables().filter((t) => inTab('live', t.tableId)),
        serverOnly: this.serverOnly().filter((t) => tabOfPhase(t.phase) === 'live'),
      },
      ended: {
        saved: this.tables().filter((t) => inTab('ended', t.tableId)),
        serverOnly: this.serverOnly().filter((t) => tabOfPhase(t.phase) === 'ended'),
      },
    };
  });

  /** Quantas mesas cada tab tem. */
  readonly counts = computed(() => {
    const groups = this.byTab();
    return {
      live: groups.live.saved.length + groups.live.serverOnly.length,
      ended: groups.ended.saved.length + groups.ended.serverOnly.length,
      archived: this.archivedList().length,
    };
  });

  private readonly tableActions = new TableActionRunner();
  /** O que deu errado ao arquivar, restaurar ou apagar uma mesa, ou ao assumir o lugar de anfitrião. */
  readonly serverError = this.tableActions.error;
  /** A mesa que está sendo arquivada, restaurada, apagada ou assumida agora (bloqueia os botões das mesas até acabar). */
  readonly serverBusy = this.tableActions.busy;

  /** A mesa que acabou de ser esquecida, guardada até o toast de desfazer fechar. */
  private undo: { tableId: string; entry: StoredTable } | null = null;

  constructor() {
    effect(() => {
      const id = this.campaignId();
      untracked(() => void this.loadServer(id));
    });
  }

  /** Pergunta ao servidor quais mesas a campanha tem. A resposta de uma campanha que já mudou é ignorada. */
  async loadServer(id = this.campaignId()): Promise<void> {
    if (id === '') {
      return;
    }
    const [list, archived] = await Promise.all([
      this.serverTables.list(id),
      this.serverTables.listArchived(id),
    ]);
    if (this.campaignId() === id) {
      this.serverList.set(list);
      this.archivedList.set(archived ?? []);
    }
  }

  /** Arquiva uma mesa no servidor (depois de confirmar): sai do jogo para todos, mas o histórico fica e dá para restaurá-la. */
  async archive(tableId: string): Promise<boolean> {
    const ok = await this.sheet.open<boolean>(ConfirmSheet, {
      label: 'Arquivar a mesa',
      data: ARCHIVE_TABLE_CONFIRM,
    });
    return (
      ok === true &&
      this.tableActions.run(tableId, async () => {
        await this.serverTables.archive(tableId);
        await this.loadServer();
        this.confirm('Mesa arquivada. Ela está na aba Arquivadas, de onde dá para restaurá-la.');
      })
    );
  }

  /** Restaura uma mesa arquivada: volta para a lista e os acessos de antes voltam a valer. */
  restoreArchived(tableId: string): Promise<boolean> {
    return this.tableActions.run(tableId, async () => {
      await this.serverTables.restore(tableId);
      await this.loadServer();
      this.confirm('Mesa restaurada. Ela voltou para a lista de mesas.');
    });
  }

  /** Apaga de vez uma mesa arquivada, com o histórico (depois de confirmar). */
  async purge(table: ArchivedTable): Promise<boolean> {
    const ok = await this.sheet.open<boolean>(ConfirmSheet, {
      label: 'Apagar a mesa de vez',
      data: purgeConfirm(archivedLine(table, Date.now())),
    });
    return (
      ok === true &&
      this.tableActions.run(table.table_id, async () => {
        await this.serverTables.purge(table.table_id);
        await this.loadServer();
        this.confirm('Mesa apagada de vez.');
      })
    );
  }

  /** Abre o histórico (o log) de uma mesa arquivada. */
  async showHistory(table: ArchivedTable): Promise<void> {
    const host = table.host_name === '' ? 'mesa' : `mesa de ${table.host_name}`;
    await this.sheet.open<boolean>(HistorySheet, {
      label: 'Histórico da mesa',
      data: { tableId: table.table_id, title: host },
    });
  }

  /** Assume o lugar de anfitrião de uma mesa que este navegador não conhece (depois de confirmar) e vai para ela. */
  async assume(tableId: string): Promise<void> {
    const campaign = this.campaign();
    if (campaign === null) {
      return;
    }
    const ok = await this.sheet.open<boolean>(ConfirmSheet, {
      label: 'Assumir como anfitrião',
      data: ASSUME_HOST_CONFIRM,
    });
    if (ok === true) {
      await this.tableActions.run(tableId, async () => {
        await this.serverTables.assumeHost(tableId, { id: campaign.id, title: campaign.title });
        await this.router.navigate(['/mesa', tableId]);
      });
    }
  }

  /**
   * Esquece a mesa, mas guarda a entrada até a pessoa desfazer ou o aviso passar: o token e o convite voltam em
   * `restore`. Devolve o título da mesa, ou `null` se este navegador não a conhecia. Um segundo "Esquecer" encerra o
   * desfazer do primeiro: o aviso é um só.
   */
  forget(tableId: string): string | null {
    const entry = this.session.get(tableId);
    if (entry === null) {
      return null;
    }
    this.session.forget(tableId);
    this.undo = { tableId, entry };
    return entry.title;
  }

  /** Volta a guardar a mesa esquecida por último. */
  restore(tableId: string): void {
    if (this.undo?.tableId === tableId) {
      this.session.save(tableId, this.undo.entry);
      this.undo = null;
    }
  }

  /** O desfazer desta mesa passou (o aviso fechou sem desfazer): a entrada guardada pode ir embora. */
  settleForget(tableId: string): void {
    if (this.undo?.tableId === tableId) {
      this.undo = null;
    }
  }

  /** Confirma uma ação por um toast passageiro (erro não passa por aqui: fica no aviso da página). */
  private confirm(message: string): void {
    this.toasts.show({ message });
  }
}
