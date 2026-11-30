import type { Resource } from '@contract/api_responses';
import type { ChoiceOption } from './choice-option';

/** Quem vê o valor de um recurso, em palavras, com o que isso muda (a ordem é a do formulário). */
export const VISIBILITY: readonly (ChoiceOption & { value: Resource['visible_to'] })[] = [
  {
    value: 'all',
    label: 'Todos veem',
    detail: 'Os jogadores, você e o mestre de IA. Pode disparar regras e entrar em fórmulas.',
  },
  {
    value: 'owner',
    label: 'Só o jogador e você',
    detail:
      'Cada jogador vê o do seu personagem; o dos NPCs, só você. Fica fora de regras e fórmulas: o resultado contaria o valor.',
  },
  {
    value: 'host',
    label: 'Só você',
    detail: 'Segredo do anfitrião. Também fica fora de regras e fórmulas.',
  },
];

/** O nome com o intervalo, como a ficha do NPC e a frase do sistema o mostram: "Estresse (de 0 a 10)". */
export function rangeLabel(resource: Pick<Resource, 'id' | 'name' | 'min' | 'max'>): string {
  return `${resource.name || resource.id} (de ${resource.min} a ${resource.max})`;
}

/** O recurso numa frase, como o jogo o entende ("Cada personagem e NPC começa com 0 de Estresse..."). */
export function describeResource(resource: Resource): string {
  const name = resource.name.trim() || resource.id;
  const who = {
    all: 'Todos veem o valor.',
    owner: 'Só o jogador de cada personagem e você veem o valor.',
    host: 'Só você vê o valor.',
  }[resource.visible_to];
  return (
    `Cada personagem e NPC começa com ${resource.default} de ${name} (a ficha de um NPC pode dar outro) e ` +
    `fica sempre entre ${resource.min} e ${resource.max}. ${who}`
  );
}

/** Um dos números de um recurso: o mínimo, o máximo ou o valor inicial. */
export type Bound = 'min' | 'max' | 'default';

/**
 * O que está errado num dos números, numa frase curta para ficar no próprio campo, ou `''` (o servidor confere o
 * mesmo; aqui a frase vem na hora). Mínimo acima do máximo aparece nos dois.
 */
export function boundProblem(resource: Resource, bound: Bound): string {
  if (resource.min > resource.max && bound !== 'default') {
    return bound === 'min' ? 'Maior que o máximo.' : 'Menor que o mínimo.';
  }
  if (bound === 'default' && (resource.default < resource.min || resource.default > resource.max)) {
    return outside(resource.min, resource.max);
  }
  return '';
}

/** "Fora de 0 a 10.": o valor não cabe nos limites. */
export function outside(min: number, max: number): string {
  return `Fora de ${min} a ${max}.`;
}

/** Algum número do recurso está errado? */
export function hasBoundProblem(resource: Resource): boolean {
  return (['min', 'max', 'default'] as const).some((b) => boundProblem(resource, b) !== '');
}
