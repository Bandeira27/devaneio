import type { ActivatedRouteSnapshot } from '@angular/router';
import { NEW_CAMPAIGN } from '@core/catalog/created-campaign';
import { inEditor } from '../sidebar/campaign-parts';

/** O id da campanha num endereço `/c/<id>/...`. */
const campaignOf = (url: string): string => url.split(/[?#]/)[0]?.split('/')[2] ?? '';

/**
 * Ir de `from` a `to` é continuar no mesmo editor? Trocar de item, de aba ou de seção não é trocar de tela: nem a página
 * vira, nem a chave cobre. Gravar a campanha nova também não é (`created` diz se o id é o que ela acabou de ganhar).
 */
export function staysInEditor(
  from: string,
  to: string,
  created: (campaignId: string) => boolean,
): boolean {
  if (!inEditor(from) || !inEditor(to)) {
    return false;
  }
  return (
    campaignOf(from) === campaignOf(to) ||
    (campaignOf(from) === NEW_CAMPAIGN && created(campaignOf(to)))
  );
}

/** O endereço que uma rota representa, dela até a última filha (a transição de tela entrega a raiz, que sozinha é vazia). */
export function urlOf(route: ActivatedRouteSnapshot): string {
  const segments: string[] = [];
  for (let at: ActivatedRouteSnapshot | null = route; at !== null; at = at.firstChild) {
    segments.push(...at.url.map((segment) => segment.path));
  }
  return `/${segments.join('/')}`;
}
