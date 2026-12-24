import type { ItemKind } from '@shared/game/references';

/** O que o aviso de remoção diz de um item: o que saiu e o que some ou fica sem dono junto. */
export function removalText(kind: ItemKind, label: string): string {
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
    default:
      return `"${label}" removido.`;
  }
}

function shorten(text: string): string {
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}
