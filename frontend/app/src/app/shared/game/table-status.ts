import type { EditorTable } from '@contract/api_responses';

type Phase = EditorTable['phase'];
type Ending = NonNullable<EditorTable['ending']>;

/** As tabs das listas de mesas: o que está aberto, o que acabou e o que foi arquivado. */
export type TableTab = 'live' | 'ended' | 'archived';

/** As tabs, na ordem em que aparecem. */
export const TABLE_TABS: readonly TableTab[] = ['live', 'ended', 'archived'];

export const TABLE_TAB_LABELS: Record<TableTab, string> = {
  live: 'Em jogo',
  ended: 'Encerradas',
  archived: 'Arquivadas',
};

const SLUGS: Record<TableTab, string> = {
  live: 'em-jogo',
  ended: 'encerradas',
  archived: 'arquivadas',
};

/** Com tantas mesas ou mais, a lista da conta ganha a busca (abaixo disso a lista cabe numa olhada). */
export const SEARCH_FROM = 7;

/** O selo de uma mesa: o texto, o tom e o ícone (a informação nunca vai só na cor). */
export interface TableSeal {
  label: string;
  tone: 'info' | 'ok' | 'warn' | 'danger' | 'neutral';
  icon: 'check' | 'danger' | null;
}

const PHASE_SEALS: Record<Phase, TableSeal> = {
  lobby: { label: 'na sala de espera', tone: 'info', icon: null },
  running: { label: 'em jogo', tone: 'ok', icon: null },
  paused: { label: 'pausada', tone: 'warn', icon: null },
  ended: { label: 'encerrada', tone: 'neutral', icon: null },
};

/**
 * O selo que fala da mesa: a fase e, numa mesa encerrada, o desfecho no lugar de "encerrada" (vencida ou perdida).
 * Encerrada sem desfecho (a antiga, de antes de o servidor guardá-lo, ou a que o anfitrião encerrou com a história
 * aberta) diz só "encerrada".
 */
export function sealOf(table: { phase: Phase; ending: Ending | null }): TableSeal {
  if (table.phase === 'ended' && table.ending === 'won') {
    return { label: 'vencida', tone: 'ok', icon: 'check' };
  }
  if (table.phase === 'ended' && table.ending === 'lost') {
    return { label: 'perdida', tone: 'danger', icon: 'danger' };
  }
  return PHASE_SEALS[table.phase];
}

/** Em que tab uma mesa aberta ou encerrada mora (as arquivadas têm a delas). */
export function tabOfPhase(phase: Phase): TableTab {
  return phase === 'ended' ? 'ended' : 'live';
}

/** A tab com que a lista abre: "em jogo", ou "encerradas" quando não há nenhuma em jogo. */
export function defaultTab(counts: { live: number; ended: number }): TableTab {
  return counts.live === 0 && counts.ended > 0 ? 'ended' : 'live';
}

/** O nome da tab na URL (`?aba=encerradas`). */
export function tabSlug(tab: TableTab): string {
  return SLUGS[tab];
}

/** A tab de um nome da URL; `null` para o que não existe. */
export function tabFromSlug(slug: string | null | undefined): TableTab | null {
  const found = (Object.keys(SLUGS) as TableTab[]).find((tab) => SLUGS[tab] === slug);
  return found ?? null;
}

const plain = (text: string): string =>
  text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Se o nome casa com o que a pessoa digitou na busca, sem ligar para caixa nem acento; busca vazia casa com tudo. */
export function matchesQuery(name: string, query: string): boolean {
  const wanted = plain(query);
  return wanted === '' || plain(name).includes(wanted);
}
