import type { PlayerView } from '@contract/api_responses';

/**
 * A linha que diz à mesa que o mestre de IA está lendo um texto livre. `speaking` é o jogador cujo texto está com
 * ele, `you` é quem olha a tela: quem escreveu lê a própria espera, os outros leem o nome de quem escreveu.
 * Vazio se ninguém fala com o mestre (ou se o jogador não está na mesa: nada de inventar um nome).
 */
export function masterReading(
  speaking: string | null,
  you: string,
  players: readonly PlayerView[],
): string {
  if (speaking === null) {
    return '';
  }
  if (speaking === you) {
    return 'O mestre está lendo o que você escreveu…';
  }
  const name = players.find((player) => player.id === speaking)?.name;
  return name === undefined ? '' : `${name} está falando com o mestre…`;
}
