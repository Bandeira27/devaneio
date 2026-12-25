import type { Action, Rule } from '@contract/api_responses';
import { groupOf } from './condition-tree';
import type { RuleCondition } from './references';
import type { Effect } from './rule-edit';
import {
  insertPiece,
  linesOf,
  moveLine,
  removeLine,
  replaceLine,
  withLinesOf,
  type ScriptDoc,
  type ScriptLine,
} from './script';

const at = (id: string): RuleCondition => ({ kind: 'at_location', location_id: id });
const turn = (n: number): RuleCondition => ({ kind: 'turn_at_least', turn: n });
const hurt = (amount: string): Effect => ({
  effect: 'damage',
  target: 'each_character',
  npc_id: null,
  amount,
  source: 'regra',
});

const rule: Rule = {
  id: 'r',
  name: 'R',
  description: 'fica',
  on: { event: 'turn_end' },
  when: [at('vila'), groupOf('none', [turn(2), groupOf('any', [turn(3)])])],
  do: [hurt('1'), hurt('2')],
  otherwise: [],
  cycle_ack: null,
};

const action: Action = {
  id: 'a',
  name: 'Benzer',
  description: '',
  role: 'action',
  llm: true,
  param: null,
  steps: [
    { effect: 'check', skill: 'lutar', difficulty: 'normal', on_pass: [hurt('1')], on_fail: [] },
    { effect: 'move', to_location_id: 'vila' },
  ] as Action['steps'],
};

const show = (doc: ScriptDoc): string[] =>
  linesOf(doc).map((l) => `${'  '.repeat(l.depth)}${l.key} ${l.body.type}`);
const line = (doc: ScriptDoc, key: string): ScriptLine => {
  const found = linesOf(doc).find((l) => l.key === key);
  if (found === undefined) {
    throw new Error(`sem a linha ${key}`);
  }
  return found;
};

describe('linhas do roteiro', () => {
  it('uma regra vira quando, se e então, com os grupos recuados', () => {
    expect(show(rule)).toEqual([
      'on trigger',
      'when word',
      '  when.0 condition',
      '  when.1 group',
      '    when.1.0 condition',
      '    when.1.1 group',
      '      when.1.1.0 condition',
      'do word',
      '  do.0 effect',
      '  do.1 effect',
    ]);
  });

  const testing: Rule = {
    ...rule,
    when: [turn(5)],
    do: [
      {
        effect: 'check',
        target: 'each_character',
        skill: 'lutar',
        difficulty: 'normal',
        on_pass: [],
        on_fail: [{ ...hurt('1'), target: 'actor' } as Effect],
      },
      hurt('2'),
    ],
    otherwise: [hurt('3')],
  };

  it('o teste de uma regra abre os dois ramos, e o "senão" vem depois do "então"', () => {
    expect(show(testing)).toEqual([
      'on trigger',
      'when word',
      '  when.0 condition',
      'do word',
      '  do.0 check',
      '    do.0.on_pass word',
      '    do.0.on_fail word',
      '      do.0.on_fail.0 effect',
      '  do.1 effect',
      'otherwise word',
      '  otherwise.0 effect',
    ]);
    expect(line(testing, 'do.0.on_fail.0').body).toMatchObject({ tester: 'each_character' });
    expect(line(testing, 'do.1').body).toMatchObject({ tester: null });
  });

  it('nos ramos só cabem efeitos, e no "senão" cabe tudo o que cabe no "então"', () => {
    const accepts = (key: string) => line(testing, key).next.accepts;
    expect(line(testing, 'do.0.on_pass').next.tester).toBe('each_character');
    expect(['do.0', 'do.0.on_pass', 'do.0.on_fail.0', 'otherwise'].map(accepts)).toEqual([
      'effect',
      'branch',
      'branch',
      'effect',
    ]);
  });

  it('escrever, trocar e apagar dentro de um ramo e do "senão" muda só aquele lugar', () => {
    const { doc, key } = insertPiece(testing, line(testing, 'do.0.on_pass').next, hurt('9'));
    expect(key).toBe('do.0.on_pass.0');
    expect(line(doc, key).body).toMatchObject({ effect: { amount: '9' } });
    expect({ ...(doc as Rule), do: testing.do }).toEqual(testing);
    const swapped = replaceLine(testing, 'otherwise.0', hurt('7')) as Rule;
    expect([swapped.otherwise, swapped.do]).toEqual([[hurt('7')], testing.do]);
    expect(show(removeLine(testing, 'do.0.on_fail.0') as Rule)).not.toContain(
      '      do.0.on_fail.0 effect',
    );
  });

  it('o "senão" é um convite, só com condição, e some quando o último efeito dele sai', () => {
    const invites = (doc: Rule) =>
      linesOf(doc).flatMap((l) => l.tails.map((t) => `${t.list} ${t.depth}`));
    const simple: Rule = { ...testing, otherwise: [], do: [hurt('1')] };
    expect(invites(simple)).toEqual(['when 1', 'do 1', 'otherwise 0']);
    expect(invites({ ...simple, when: [] })).toEqual(['when 1', 'do 1']);
    const without = removeLine(testing, 'otherwise.0') as Rule;
    expect(without.otherwise).toEqual([]);
    expect(show(without)).not.toContain('otherwise word');
  });

  it('desfazer devolve também o "senão"', () => {
    expect(withLinesOf({ ...testing, name: 'Outro', otherwise: [] }, testing)).toEqual({
      ...testing,
      name: 'Outro',
    });
  });

  it('uma ação vira os passos, e o teste abre os dois ramos', () => {
    expect(show(action)).toEqual([
      'steps word',
      '  steps.0 step',
      '    steps.0.on_pass word',
      '      steps.0.on_pass.0 step',
      '    steps.0.on_fail word',
      '  steps.1 step',
    ]);
  });

  it('uma lista de condições tem a cabeça e as linhas dela', () => {
    expect(show([at('vila')])).toEqual(['when word', '  when.0 condition']);
    expect(show([])).toEqual(['when word']);
  });

  it('cada linha sabe onde mora na campanha, para o erro do servidor chegar nela', () => {
    expect(line(rule, 'when.0').path).toBe('when.0');
    expect(line(rule, 'when.1.0').path).toBe('when.1.condition.of.0');
    expect(line(rule, 'when.1.1.0').path).toBe('when.1.condition.of.1.of.0');
    expect(line(rule, 'do.1').path).toBe('do.1');
    expect(line(action, 'steps.0.on_pass.0').path).toBe('steps.0.on_pass.0');
    expect(line([at('vila')], 'when.0').path).toBe('0'); // a lista é o próprio lugar
  });

  it('o que a tela não monta só se lê, dizendo o que é', () => {
    const deep = groupOf('any', [groupOf('any', [groupOf('all', [turn(1), turn(2)])])]);
    expect(line([deep], 'when.0.0.0').body).toEqual({ type: 'closed', count: 2 });
    const twice: RuleCondition = { kind: 'not', condition: { kind: 'not', condition: turn(1) } };
    expect(line([twice], 'when.0').body).toEqual({ type: 'closed', count: 0 });
  });

  it('só oferece grupo onde a tela ainda o monta', () => {
    expect(line(rule, 'when.0').next.groups).toBe(true); // embaixo dela, na lista de fora
    expect(line(rule, 'when.1.0').next.groups).toBe(true); // dentro do primeiro grupo
    expect(line(rule, 'when.1.1.0').next.groups).toBe(false);
  });

  it('a última linha de cada parte convida a acrescentar outra ali', () => {
    const tails = (doc: ScriptDoc): string[] =>
      linesOf(doc).flatMap((l) => l.tails.map((t) => `${l.key} > ${t.list}.${t.at} ${t.accepts}`));
    expect(tails(rule)).toEqual([
      'when.1.1.0 > when.2 condition',
      'do.1 > do.2 effect',
      'do.1 > otherwise.0 effect',
    ]);
    expect(tails(action)).toEqual([
      'steps.0.on_pass.0 > steps.0.on_pass.1 leaf',
      'steps.0.on_fail > steps.0.on_fail.0 leaf',
      'steps.1 > steps.2 step',
    ]);
    expect(tails([])).toEqual(['when > when.0 condition']);
  });
});

describe('mexer nas linhas', () => {
  it('trocar cada linha por ela mesma devolve o mesmo documento, em todo lugar', () => {
    for (const doc of [rule, action, rule.when]) {
      const before = structuredClone(doc);
      for (const one of linesOf(doc)) {
        const { body } = one;
        const value =
          body.type === 'condition'
            ? body.line
            : body.type === 'group'
              ? body.mode
              : body.type === 'trigger'
                ? body.trigger
                : body.type === 'effect'
                  ? body.effect
                  : body.type === 'step'
                    ? body.step
                    : null;
        if (value !== null) {
          expect(replaceLine(doc, one.key, value)).toEqual(before);
        }
      }
      expect(doc).toEqual(before);
    }
  });

  it('Enter numa linha põe a nova logo embaixo; na cabeça de um grupo, dentro dele', () => {
    const below = insertPiece(rule, line(rule, 'when.0').next, turn(9));
    expect(below.key).toBe('when.1');
    expect((below.doc as Rule).when[1]).toEqual(turn(9));

    const inside = insertPiece(rule, line(rule, 'when.1').next, turn(9));
    expect(inside.key).toBe('when.1.0');
    expect((inside.doc as Rule).when[1]).toEqual(
      groupOf('none', [turn(9), turn(2), groupOf('any', [turn(3)])]),
    );

    const effect = insertPiece(rule, line(rule, 'do').next, hurt('9'));
    expect((effect.doc as Rule).do.map((e) => ('amount' in e ? e.amount : ''))).toEqual([
      '9',
      '1',
      '2',
    ]);

    const leaf = insertPiece(action, line(action, 'steps.0.on_fail').next, hurt('3'));
    expect(leaf.key).toBe('steps.0.on_fail.0');
    expect((leaf.doc as Action).steps[0]).toMatchObject({ on_fail: [hurt('3')] });
  });

  it('mover troca com a vizinha da mesma lista e segue a linha; nas pontas não faz nada', () => {
    const moved = moveLine(rule, 'do.0', 1);
    expect(moved?.key).toBe('do.1');
    expect((moved?.doc as Rule).do).toEqual([hurt('2'), hurt('1')]);
    expect(moveLine(rule, 'do.0', -1)).toBeNull();
    expect(moveLine(rule, 'on', 1)).toBeNull();
    const inside = moveLine(rule, 'when.1.0', 1);
    expect((inside?.doc as Rule).when[1]).toEqual(
      groupOf('none', [groupOf('any', [turn(3)]), turn(2)]),
    );
  });

  it('apagar tira só aquela linha (o grupo, com tudo dentro), e o que não pode sair diz por quê', () => {
    expect((removeLine(rule, 'when.1') as Rule).when).toEqual([at('vila')]);
    expect((removeLine(rule, 'when.1.0') as Rule).when[1]).toEqual(
      groupOf('none', [groupOf('any', [turn(3)])]),
    );
    expect(line(rule, 'when.1.1.0').stuck).toContain('grupo');
    expect(removeLine(rule, 'when.1.1.0')).toBeNull();

    const short: Rule = { ...rule, do: [hurt('1')] };
    expect(line(short, 'do.0').stuck).toContain('efeito');
    expect(removeLine(short, 'do.0')).toBeNull();
    expect(line(rule, 'on').stuck).toContain('evento');
    expect(removeLine([at('vila')], 'when.0')).toEqual([]);
    expect(line(action, 'steps.0.on_pass.0').stuck).toBe(''); // um ramo pode ficar vazio
  });

  it('o que não é linha (nome, descrição, confirmação de ciclo) nunca muda', () => {
    const next = removeLine(rule, 'when.0') as Rule;
    expect({ ...next, when: rule.when }).toEqual(rule);
  });
});
