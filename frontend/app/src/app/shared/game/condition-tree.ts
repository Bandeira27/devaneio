import type { RuleCondition } from './references';
import { asLine, type ConditionLine } from './rule-edit';

/**
 * As condições como árvore: linhas simples e grupos ("ao menos uma destas", "todas estas", "nenhuma destas", "nem
 * todas estas"), como funções puras. Cada nível cuida da própria lista; o grupo troca a de dentro por `withChildren`.
 * Vale para regras, marcos e fatos (as condições de marco e fato são as de regra sem "essa pessoa").
 */

/** Como as condições de um grupo se juntam. */
export type GroupMode = 'any' | 'all' | 'none' | 'notall';

/** Os modos, na ordem do menu, com o texto da frase e uma linha que explica. */
export const GROUP_MODES: readonly { mode: GroupMode; label: string; hint: string }[] = [
  { mode: 'any', label: 'ao menos uma destas', hint: 'Basta uma valer (“ou”)' },
  { mode: 'all', label: 'todas estas', hint: 'Todas precisam valer (“e”)' },
  { mode: 'none', label: 'nenhuma destas', hint: 'Nenhuma pode valer' },
  { mode: 'notall', label: 'nem todas estas', hint: 'Pelo menos uma não vale' },
];

/** Até que nível a tela monta grupos (mais fundo que isso, o grupo só se lê). */
export const MAX_SCREEN_DEPTH = 2;

/** Uma condição vista pela tela: uma linha, um grupo, ou uma combinação que a tela não monta. */
export type ConditionNode =
  | { type: 'line'; line: ConditionLine }
  | { type: 'group'; mode: GroupMode; of: RuleCondition[] }
  | { type: 'other' };

type Group = Extract<RuleCondition, { kind: 'any' | 'all' }>;

/**
 * A condição tem partes que a tela não mostra como linhas (uma combinação montada no arquivo, ou um grupo além de
 * `MAX_SCREEN_DEPTH`)? `depth` é o nível em que ela está (1 é a lista de fora).
 */
export function hidesLines(condition: RuleCondition, depth = 1): boolean {
  const node = nodeOf(condition);
  if (node.type === 'other') {
    return true;
  }
  if (node.type === 'group') {
    return depth > MAX_SCREEN_DEPTH || node.of.some((c) => hidesLines(c, depth + 1));
  }
  return false;
}

/** O que a condição é para a tela. `not` de grupo vira os modos "nenhuma" e "nem todas". */
export function nodeOf(condition: RuleCondition): ConditionNode {
  const line = asLine(condition);
  if (line !== null) {
    return { type: 'line', line };
  }
  if (condition.kind === 'any' || condition.kind === 'all') {
    return { type: 'group', mode: condition.kind, of: [...condition.of] };
  }
  if (condition.kind === 'not') {
    const inner = condition.condition;
    if (inner.kind === 'any') {
      return { type: 'group', mode: 'none', of: [...inner.of] };
    }
    if (inner.kind === 'all') {
      return { type: 'group', mode: 'notall', of: [...inner.of] };
    }
  }
  return { type: 'other' }; // "não" de "não": só o arquivo monta
}

/** O grupo como condição. `of` não pode ser vazio: o servidor recusa grupo sem condição. */
export function groupOf(mode: GroupMode, of: readonly RuleCondition[]): RuleCondition {
  const list = [...of] as Group['of'];
  switch (mode) {
    case 'any':
    case 'all':
      return { kind: mode, of: list } as RuleCondition;
    case 'none':
      return { kind: 'not', condition: { kind: 'any', of: list } } as RuleCondition;
    case 'notall':
      return { kind: 'not', condition: { kind: 'all', of: list } } as RuleCondition;
  }
}

/** O mesmo grupo com outro modo (as condições de dentro ficam). */
export function withMode(condition: RuleCondition, mode: GroupMode): RuleCondition {
  const node = nodeOf(condition);
  return node.type === 'group' ? groupOf(mode, node.of) : condition;
}

/** O mesmo grupo com outras condições dentro (o modo fica). */
export function withChildren(
  condition: RuleCondition,
  of: readonly RuleCondition[],
): RuleCondition {
  const node = nodeOf(condition);
  return node.type === 'group' ? groupOf(node.mode, of) : condition;
}
