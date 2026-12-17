import { Signal, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { tabFromSlug, tabSlug, type TableTab } from './table-status';

/** A tab escolhida de uma lista de mesas, guardada na URL (`?aba=encerradas`) e lida dela. */
export interface QueryTab {
  value: Signal<TableTab>;
  /** Muda a tab; a promessa termina quando a URL já mudou. */
  set(tab: TableTab): Promise<boolean>;
}

/**
 * A tab de uma lista mora na URL, para o botão de voltar do navegador voltar de tab e para um link abrir a tab certa.
 * Vale `?aba=` se for uma das `allowed`; senão, `fallback` (a tab com que a lista abre). Chamar no construtor.
 */
export function queryTab(
  allowed: Signal<readonly TableTab[]>,
  fallback: Signal<TableTab>,
): QueryTab {
  const router = inject(Router);
  const route = inject(ActivatedRoute);
  const params = toSignal(route.queryParamMap, { initialValue: route.snapshot.queryParamMap });
  const value = computed(() => {
    const wanted = tabFromSlug(params().get('aba'));
    return wanted !== null && allowed().includes(wanted) ? wanted : fallback();
  });
  return {
    value,
    set: (tab) =>
      router.navigate([], {
        relativeTo: route,
        queryParams: { aba: tabSlug(tab) },
        queryParamsHandling: 'merge',
      }),
  };
}
