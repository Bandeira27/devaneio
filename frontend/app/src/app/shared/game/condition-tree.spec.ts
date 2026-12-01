import { groupOf, hidesLines, nodeOf, withChildren, withMode } from './condition-tree';
import type { RuleCondition } from './references';

const at: RuleCondition = { kind: 'at_location', location_id: 'vila' };
const down: RuleCondition = { kind: 'npc_down', npc_id: 'bram' };

describe('árvore de condições', () => {
  it('os quatro modos viram any, all e not em volta deles, e voltam', () => {
    expect(groupOf('any', [at])).toEqual({ kind: 'any', of: [at] });
    expect(groupOf('all', [at, down])).toEqual({ kind: 'all', of: [at, down] });
    expect(groupOf('none', [at])).toEqual({ kind: 'not', condition: { kind: 'any', of: [at] } });
    expect(groupOf('notall', [at])).toEqual({ kind: 'not', condition: { kind: 'all', of: [at] } });
    for (const mode of ['any', 'all', 'none', 'notall'] as const) {
      expect(nodeOf(groupOf(mode, [at, down]))).toEqual({ type: 'group', mode, of: [at, down] });
    }
  });

  it('uma condição simples é linha, negada ou não; "não" de "não" a tela não monta', () => {
    expect(nodeOf(at)).toEqual({ type: 'line', line: { condition: at, negated: false } });
    expect(nodeOf({ kind: 'not', condition: at })).toEqual({
      type: 'line',
      line: { condition: at, negated: true },
    });
    expect(nodeOf({ kind: 'not', condition: { kind: 'not', condition: at } })).toEqual({
      type: 'other',
    });
  });

  it('trocar o modo mantém as de dentro; trocar as de dentro mantém o modo; nada muda o original', () => {
    const group = groupOf('any', [at]);
    const before = structuredClone(group);
    expect(withMode(group, 'notall')).toEqual(groupOf('notall', [at]));
    expect(withChildren(groupOf('none', [at]), [down, at])).toEqual(groupOf('none', [down, at]));
    expect(group).toEqual(before);
    expect(withMode(at, 'all')).toBe(at); // linha não tem modo
  });
});

describe('o que a tela mostra em linhas', () => {
  const group = (of: RuleCondition[]): RuleCondition => groupOf('any', of);
  it('linhas e grupos até dois níveis se mostram; mais fundo ou "não" de "não", não', () => {
    expect(hidesLines(at)).toBe(false);
    expect(hidesLines(group([at, group([down])]))).toBe(false);
    expect(hidesLines(group([group([group([at])])]))).toBe(true);
    expect(hidesLines({ kind: 'not', condition: { kind: 'not', condition: at } })).toBe(true);
    expect(hidesLines(group([{ kind: 'not', condition: { kind: 'not', condition: at } }]))).toBe(
      true,
    );
  });
});
