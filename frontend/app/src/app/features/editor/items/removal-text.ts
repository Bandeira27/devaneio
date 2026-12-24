import type { Campaign } from '@contract/api_responses';
import type { ItemEntry } from '@shared/game/campaign-index';
import { resourceUsage } from '@shared/game/references';

/** O que o aviso de remoção diz de um item: o que saiu e o que some ou fica sem dono junto. */
export function removalText(item: ItemEntry, campaign: Campaign): string {
  const { kind, label } = item;
  switch (kind) {
    case 'location':
      return `Local "${label}" removido. As ligações para ele somem e os NPCs que estavam nele ficam sem local.`;
    case 'npc':
      return `NPC "${label}" removido. Os fatos que falavam dele ficam sem assunto.`;
    case 'faction':
      return `Facção "${label}" removida. Os NPCs que pertenciam a ela ficam sem facção.`;
    case 'beat':
      return `Marco "${label}" removido. Os marcos que exigiam este perdem o requisito. As condições que citavam este marco ficam sem marco, e o editor avisa.`;
    case 'fact':
      return `Fato "${shorten(label)}" removido. Ele deixa de existir na campanha.`;
    case 'lore':
      return `Página "${label}" removida da crônica.`;
    case 'rule':
      return `Regra "${label}" removida. As confirmações de ciclo que a citavam ficam com erro até você mudá-las.`;
    case 'action':
      return `Ação "${label}" removida.`;
    case 'resource': {
      const usage = resourceUsage(campaign, item.id);
      return [
        `Recurso "${label}" removido.`,
        ...(campaign.npcs.some((n) => Object.hasOwn(n.resources, item.id))
          ? ['Os valores iniciais dos NPCs saem junto.']
          : []),
        ...(usage.some((u) => u.where !== 'npc' || u.exposes)
          ? ['As regras e condições que o usam ficam com erro até você mudá-las.']
          : []),
      ].join(' ');
    }
    case 'sheet':
      return `Campo "${label}" removido da ficha.`;
  }
}

function shorten(text: string): string {
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}
