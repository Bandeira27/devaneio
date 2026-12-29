const DAY = 24 * 60 * 60 * 1000;

/** Quando algo aconteceu, em palavras que cabem numa lista: "hoje", "ontem", "há 3 dias" ou a data. */
export function whenOf(time: number, now: number): string {
  const days = Math.round((startOfDay(now) - startOfDay(time)) / DAY);
  if (days <= 0) {
    return 'hoje';
  }
  if (days === 1) {
    return 'ontem';
  }
  if (days < 7) {
    return `há ${days} dias`;
  }
  return new Date(time).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });
}

/** O dia e a hora exatos ("14 de nov., 21:05"), para distinguir registros que cairiam no mesmo "ontem". */
export function dateTimeOf(time: number): string {
  return new Date(time).toLocaleString('pt-BR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** `dateTimeOf` se `exact`, senão `whenOf`: o "quando" de um registro, que se distingue pela hora quando o nome se repete. */
export function whenText(time: number, now: number, exact: boolean): string {
  return exact ? dateTimeOf(time) : whenOf(time, now);
}

/** A hora de algo que se salva muitas vezes: "às 12:23", "ontem, às 22:14" ou, mais longe, o dia e a hora. */
export function clockOf(time: number, now: number): string {
  const day = whenOf(time, now);
  if (day !== 'hoje' && day !== 'ontem') {
    return `em ${dateTimeOf(time)}`;
  }
  const hour = new Date(time).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return day === 'hoje' ? `às ${hour}` : `ontem, às ${hour}`;
}

function startOfDay(time: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}
