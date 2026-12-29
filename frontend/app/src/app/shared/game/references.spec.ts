import type { Campaign, Resource, Rule } from '@contract/api_responses';
import { hostCampaign } from '../../testing/fixtures';
import { addResource, formulaName, freeId, removeItem, renameId, resource } from './campaign-edit';
import {
  changesResource,
  renameInCondition,
  renameInFormula,
  renameInRule,
  resourceUsage,
  type ItemKind,
  type RuleCondition,
  type Usage,
} from './references';

const stress: Resource = { ...resource('ESTRESSE', 'Estresse'), max: 10 };

/** Uma regra que cita o Estresse em todo lugar possível: gatilho, condição aninhada, efeito e fórmulas. */
const estafa: Rule = {
  id: 'estafa',
  name: 'Estafa',
  description: '',
  on: { event: 'resource_changed', resource: 'ESTRESSE', direction: 'up' },
  when: [
    {
      kind: 'not',
      condition: {
        kind: 'resource_at_least',
        who: 'actor',
        npc_id: null,
        resource: 'ESTRESSE',
        value: 10,
      },
    },
  ],
  do: [
    {
      effect: 'change_resource',
      target: 'actor',
      npc_id: null,
      resource: 'ESTRESSE',
      by: '-ESTRESSE / 2',
    },
    { effect: 'damage', target: 'actor', npc_id: null, amount: '1d4 + ESTRESSE', source: '' },
  ],
  otherwise: [],
  cycle_ack: null,
};

/** Uma regra que cita local, NPC, marco e fato, mas nenhum recurso. */
const passagem: Rule = {
  id: 'passagem',
  name: 'Passagem',
  description: '',
  on: { event: 'move', to_location_id: 'floresta', from_location_id: 'vila' },
  when: [{ kind: 'npc_down', npc_id: 'ferreiro' }],
  do: [
    { effect: 'reveal_fact', fact_id: 'culto' },
    { effect: 'complete_beat', beat_id: 'chegada' },
    { effect: 'change_disposition', target: 'npc', npc_id: 'monge', by: '1' },
  ],
  otherwise: [],
  cycle_ack: null,
};

const base: Campaign = {
  ...hostCampaign,
  resources: [stress],
  rules: [estafa, passagem],
  npcs: hostCampaign.npcs.map((n, i) => (i === 0 ? { ...n, resources: { ESTRESSE: 3 } } : n)),
  beats: hostCampaign.beats.map((b, i) =>
    i === 0
      ? {
          ...b,
          activate_when: [
            {
              kind: 'any',
              of: [
                {
                  kind: 'resource_at_most',
                  who: 'any_character',
                  npc_id: null,
                  resource: 'ESTRESSE',
                  value: 2,
                },
              ],
            },
          ],
        }
      : b,
  ),
};

describe('referências entre itens', () => {
  it('trocar um nome numa fórmula troca a palavra inteira e deixa o resto', () => {
    expect(renameInFormula('2d6 - ESTRESSE / 3 + ESTRESSE_MAX', 'ESTRESSE', 'TENSAO')).toBe(
      '2d6 - TENSAO / 3 + ESTRESSE_MAX',
    );
    expect(renameInFormula('max(ESTRESSE,1)', 'ESTRESSE', 'T')).toBe('max(T,1)');
    expect(renameInFormula('2D6 + D6', 'D6', 'X')).toBe('2D6 + X'); // colado ao número não é um nome
  });

  it('renomear um recurso troca o id em todo lugar: lista, NPC, condição aninhada, gatilho, efeito e fórmulas', () => {
    const c = renameId(base, 'resource', 'ESTRESSE', 'TENSAO');
    expect(c.resources.map((r) => r.id)).toEqual(['TENSAO']);
    expect(c.npcs[0]?.resources).toEqual({ TENSAO: 3 });
    expect(JSON.stringify(c.beats[0]?.activate_when)).toContain('"resource":"TENSAO"');
    const rule = c.rules[0];
    expect(rule?.on).toEqual({ event: 'resource_changed', resource: 'TENSAO', direction: 'up' });
    expect(JSON.stringify(rule?.when)).toContain('"resource":"TENSAO"');
    expect(rule?.do[0]).toMatchObject({ resource: 'TENSAO', by: '-TENSAO / 2' });
    expect(rule?.do[1]).toMatchObject({ amount: '1d4 + TENSAO' });
    expect(JSON.stringify(c)).not.toContain('ESTRESSE');
    expect(base.resources[0]?.id).toBe('ESTRESSE'); // a original não muda
  });

  it('renomear local, NPC, marco e fato também chega às regras', () => {
    let c = renameId(base, 'location', 'floresta', 'mata');
    c = renameId(c, 'location', 'vila', 'aldeia');
    c = renameId(c, 'npc', 'ferreiro', 'bram');
    c = renameId(c, 'npc', 'monge', 'vael');
    c = renameId(c, 'fact', 'culto', 'seita');
    c = renameId(c, 'beat', 'chegada', 'chegou');
    const rule = c.rules[1];
    expect(rule?.on).toEqual({ event: 'move', to_location_id: 'mata', from_location_id: 'aldeia' });
    expect(rule?.when).toEqual([{ kind: 'npc_down', npc_id: 'bram' }]);
    expect(rule?.do).toEqual([
      { effect: 'reveal_fact', fact_id: 'seita' },
      { effect: 'complete_beat', beat_id: 'chegou' },
      { effect: 'change_disposition', target: 'npc', npc_id: 'vael', by: '1' },
    ]);
  });

  it('renomear NPC e local chega ao gatilho de conversa e às condições dos tópicos', () => {
    const talking: Campaign = {
      ...base,
      npcs: base.npcs.map((n) =>
        n.id === 'ferreiro'
          ? {
              ...n,
              talk: {
                mode: 'lines',
                voice: '',
                topics: [
                  {
                    id: 'oficio',
                    label: 'O ofício',
                    text: 'Forjo.',
                    text_fail: '',
                    when: [{ kind: 'at_location', location_id: 'vila' }],
                    once: true,
                    parley: false,
                    costs_action: false,
                    check: null,
                  },
                ],
              },
            }
          : n,
      ),
      rules: [
        ...base.rules,
        {
          id: 'fala',
          name: 'Fala',
          description: '',
          on: { event: 'talk', npc_id: 'ferreiro', topic_id: 'oficio', passed: null },
          when: [],
          do: [{ effect: 'complete_beat', beat_id: 'chegada' }],
          otherwise: [],
          cycle_ack: null,
        },
      ],
    };
    const c = renameId(renameId(talking, 'npc', 'ferreiro', 'bram'), 'location', 'vila', 'aldeia');
    expect(c.rules.at(-1)?.on).toEqual({
      event: 'talk',
      npc_id: 'bram',
      topic_id: 'oficio',
      passed: null,
    });
    expect(c.npcs.find((n) => n.id === 'bram')?.talk?.topics[0]?.when).toEqual([
      { kind: 'at_location', location_id: 'aldeia' },
    ]);
  });

  it('a condição de um tópico conta como uso que expõe o recurso', () => {
    const topic = {
      id: 'oficio',
      label: 'O ofício',
      text: 'Forjo.',
      text_fail: '',
      when: [
        {
          kind: 'resource_at_least' as const,
          who: 'any_character' as const,
          npc_id: null,
          resource: 'ESTRESSE',
          value: 3,
        },
      ],
      once: true,
      parley: false,
      costs_action: false,
      check: null,
    };
    const c: Campaign = {
      ...base,
      resources: [...base.resources, stress],
      npcs: base.npcs.map((n, i) =>
        i === 0 ? { ...n, talk: { mode: 'lines', voice: '', topics: [topic] } } : n,
      ),
    };
    expect(resourceUsage(c, 'ESTRESSE')).toContainEqual({
      where: 'npc',
      name: c.npcs[0]?.name,
      exposes: true,
      index: 0,
    });
  });

  it('renomear outro tipo nunca mexe nas fórmulas, mesmo com o mesmo texto', () => {
    const c = renameId(base, 'npc', 'ESTRESSE', 'x');
    expect(c.rules[0]?.do[0]).toMatchObject({ by: '-ESTRESSE / 2' });
  });

  it('remover um recurso tira os valores iniciais dos NPCs e deixa as regras como estão', () => {
    const c = removeItem(base, 'resource', 'ESTRESSE');
    expect(c.resources).toEqual([]);
    expect(c.npcs[0]?.resources).toEqual({});
    expect(c.rules).toEqual(base.rules); // o validador aponta, o autor decide
  });

  it('onde um recurso é usado: regras, marcos e NPCs, e nada para quem não o cita', () => {
    expect(resourceUsage(base, 'ESTRESSE')).toEqual([
      { where: 'regra', name: 'Estafa', exposes: true, index: 0 },
      { where: 'marco', name: 'Chegada', exposes: true, index: 0 },
      { where: 'npc', name: 'Bram', exposes: false, index: 0 },
    ]);
    expect(resourceUsage(base, 'FE')).toEqual([]);
  });

  it('o nome nas fórmulas sai do nome: maiúsculas sem acento, começando por letra, sem repetir o sistema', () => {
    expect(formulaName('Pontos de Fé')).toBe('PONTOS_DE_FE');
    expect(formulaName('3 flechas')).toBe('R_3_FLECHAS');
    expect(formulaName('???')).toBe('RECURSO');
    expect(freeId(base, 'resource', 'Estresse')).toBe('ESTRESSE_2');
    expect(freeId(base, 'resource', 'For', undefined, ['FOR'])).toBe('FOR_2');
    const added = addResource(base, 'Fé', ['FOR']);
    expect(added.resources.at(-1)).toEqual({ ...resource('FE', 'Fé') });
  });

  it('renomear marco e fato chega aos gatilhos; NPC chega ao npc_id de todo efeito', () => {
    const rule = (on: Rule['on'], effects: Rule['do'] | []): Rule =>
      ({ ...passagem, on, when: [], do: effects }) as Rule;
    const c: Campaign = {
      ...base,
      rules: [
        rule({ event: 'beat_done', beat_id: 'chegada' }, [
          { effect: 'fail_beat', beat_id: 'chegada' },
        ]),
        rule({ event: 'reveal', fact_id: 'culto' }, [{ effect: 'reveal_fact', fact_id: 'culto' }]),
        rule({ event: 'turn_end' }, [
          {
            effect: 'change_resource',
            target: 'npc',
            npc_id: 'ferreiro',
            resource: 'ESTRESSE',
            by: '1',
          },
          {
            effect: 'set_resource',
            target: 'npc',
            npc_id: 'ferreiro',
            resource: 'ESTRESSE',
            to: '1',
          },
          { effect: 'damage', target: 'npc', npc_id: 'ferreiro', amount: '1', source: '' },
          { effect: 'heal', target: 'npc', npc_id: 'ferreiro', amount: '1', source: '' },
          { effect: 'give_item', target: 'npc', npc_id: 'ferreiro', item: 'adaga' },
          { effect: 'take_item', target: 'npc', npc_id: 'ferreiro', item: 'adaga' },
          { effect: 'activate_beat', beat_id: 'chegada' },
        ]),
      ],
    };
    let out = renameId(c, 'beat', 'chegada', 'chegou');
    out = renameId(out, 'fact', 'culto', 'seita');
    out = renameId(out, 'npc', 'ferreiro', 'bram');
    expect(out.rules[0]?.on).toEqual({ event: 'beat_done', beat_id: 'chegou' });
    expect(out.rules[0]?.do).toEqual([{ effect: 'fail_beat', beat_id: 'chegou' }]);
    expect(out.rules[1]?.on).toEqual({ event: 'reveal', fact_id: 'seita' });
    const effects = out.rules[2]?.do ?? [];
    expect(effects.slice(0, 6).map((e) => ('npc_id' in e ? e.npc_id : null))).toEqual(
      Array(6).fill('bram'),
    );
    expect(effects[6]).toEqual({ effect: 'activate_beat', beat_id: 'chegou' });
  });

  it('id igual em tipos diferentes: renomear um não mexe no outro', () => {
    const c = renameId(base, 'location', 'ferreiro', 'x');
    expect(c.rules[1]?.when).toEqual([{ kind: 'npc_down', npc_id: 'ferreiro' }]);
    expect(renameId(base, 'npc', 'floresta', 'x').rules[1]?.on).toEqual(passagem.on);
  });

  it('recurso nunca é assunto de fato: renomear ou remover um recurso deixa o about como está', () => {
    const c: Campaign = {
      ...base,
      facts: [{ id: 'culto', text: 'Bram é do culto.', about: 'ESTRESSE', reveal_when: [] }],
    };
    expect(renameId(c, 'resource', 'ESTRESSE', 'T').facts[0]?.about).toBe('ESTRESSE');
    expect(removeItem(c, 'resource', 'ESTRESSE').facts[0]?.about).toBe('ESTRESSE');
  });

  it('renomear e remover um recurso mantêm os outros valores iniciais do NPC, sem mudar a original', () => {
    const c: Campaign = {
      ...base,
      npcs: base.npcs.map((n, i) => (i === 0 ? { ...n, resources: { ESTRESSE: 3, FE: 1 } } : n)),
    };
    const before = structuredClone(c);
    expect(renameId(c, 'resource', 'ESTRESSE', 'TENSAO').npcs[0]?.resources).toEqual({
      TENSAO: 3,
      FE: 1,
    });
    expect(removeItem(c, 'resource', 'ESTRESSE').npcs[0]?.resources).toEqual({ FE: 1 });
    expect(c).toEqual(before);
  });

  it('o uso conta fatos e, sem nome, mostra o id', () => {
    const c: Campaign = {
      ...base,
      rules: [{ ...estafa, name: '' }],
      facts: [
        {
          id: 'poco',
          text: 'A chave está no poco.',
          about: null,
          reveal_when: [
            {
              kind: 'resource_at_least',
              who: 'any_character',
              npc_id: null,
              resource: 'ESTRESSE',
              value: 1,
            },
          ],
        },
      ],
    };
    const usage = resourceUsage(c, 'ESTRESSE');
    expect(usage).toContainEqual({ where: 'regra', name: 'estafa', exposes: true, index: 0 });
    expect(usage).toContainEqual({
      where: 'fato',
      name: 'A chave está no poco.',
      exposes: true,
      index: 0,
    });
  });

  it('nomes vizinhos numa fórmula ficam como estão, e o nome cortado não termina em _', () => {
    expect(renameInFormula('MAX_ESTRESSE + ESTRESSE2 + _ESTRESSE', 'ESTRESSE', 'T')).toBe(
      'MAX_ESTRESSE + ESTRESSE2 + _ESTRESSE',
    );
    const long = formulaName(`${'a'.repeat(23)} b`);
    expect(long.length).toBeLessThanOrEqual(24);
    expect(long.endsWith('_')).toBe(false);
  });

  it('a regra que só muda o recurso cita sem expor; gatilho, condição ou fórmula expõem', () => {
    const only = (patch: Partial<Rule>): Rule => ({
      ...estafa,
      on: { event: 'turn_end' },
      when: [],
      do: [
        { effect: 'change_resource', target: 'actor', npc_id: null, resource: 'ESTRESSE', by: '1' },
      ],
      ...patch,
    });
    const usage = (rule: Rule) => resourceUsage({ ...base, rules: [rule] }, 'ESTRESSE')[0];
    expect(usage(only({}))).toEqual({ where: 'regra', name: 'Estafa', exposes: false, index: 0 });
    expect(usage(only({ on: estafa.on }))?.exposes).toBe(true);
    expect(usage(only({ when: estafa.when }))?.exposes).toBe(true);
    expect(
      usage(
        only({
          do: [{ effect: 'heal', target: 'actor', npc_id: null, amount: 'ESTRESSE', source: '' }],
        }),
      )?.exposes,
    ).toBe(true);
  });

  it('o uso diz a posição de cada lugar, para a tela levar até ele', () => {
    const c: Campaign = {
      ...base,
      rules: [passagem, estafa],
      npcs: base.npcs.map((n, i) => ({
        ...n,
        resources: (i === 1 ? { ESTRESSE: 2 } : {}) as Record<string, number>,
      })),
    };
    expect(resourceUsage(c, 'ESTRESSE')).toEqual([
      { where: 'regra', name: 'Estafa', exposes: true, index: 1 },
      { where: 'marco', name: 'Chegada', exposes: true, index: 0 },
      { where: 'npc', name: 'Vael', exposes: false, index: 1 },
    ]);
  });

  it('alcança os efeitos dos ramos de um teste: renomear, uso e fórmula que expõe', () => {
    const inside = (by: string): Rule['do'] => [
      {
        effect: 'check',
        target: 'each_character',
        skill: 'lutar',
        difficulty: 'normal',
        on_pass: [{ effect: 'reveal_fact', fact_id: 'altar' }],
        on_fail: [
          { effect: 'change_resource', target: 'actor', npc_id: null, resource: 'ESTRESSE', by },
        ],
      },
    ];
    const rule = (by: string): Rule => ({ ...passagem, do: inside(by) });
    const campaign = { ...hostCampaign, resources: [stress], actions: [], rules: [rule('1')] };
    const uses = (c: Campaign) => resourceUsage(c, 'ESTRESSE').filter((u) => u.where === 'regra');
    expect(uses(campaign).map((u) => u.exposes)).toEqual([false]);
    expect(changesResource(campaign, uses(campaign)[0] as Usage, 'ESTRESSE')).toBe(true);
    expect(uses({ ...campaign, rules: [rule('ESTRESSE')] }).map((u) => u.exposes)).toEqual([true]);
    const renamed = renameInRule(rule('ESTRESSE'), {
      kind: 'resource',
      from: 'ESTRESSE',
      to: 'TENSAO',
    });
    expect(JSON.stringify(renamed.do)).not.toContain('ESTRESSE');
    const moved = renameInRule(rule('1'), { kind: 'fact', from: 'altar', to: 'pedra' });
    expect(JSON.stringify(moved.do)).toContain('pedra');
    // O "senão" conta do mesmo jeito.
    const other: Rule = { ...rule('1'), do: passagem.do, otherwise: inside('ESTRESSE') };
    expect(uses({ ...campaign, rules: [other] }).map((u) => u.exposes)).toEqual([true]);
    const swapped = renameInRule(other, { kind: 'resource', from: 'ESTRESSE', to: 'TENSAO' });
    expect(JSON.stringify(swapped.otherwise)).not.toContain('ESTRESSE');
  });
});

describe('renomear um item citado por uma condição', () => {
  it.each<[ItemKind, RuleCondition, RuleCondition]>([
    ['npc', { kind: 'npc_hostile', npc_id: 'a' }, { kind: 'npc_hostile', npc_id: 'b' }],
    ['beat', { kind: 'beat_active', beat_id: 'a' }, { kind: 'beat_active', beat_id: 'b' }],
    ['beat', { kind: 'beat_failed', beat_id: 'a' }, { kind: 'beat_failed', beat_id: 'b' }],
    ['fact', { kind: 'fact_revealed', fact_id: 'a' }, { kind: 'fact_revealed', fact_id: 'b' }],
  ])('%s: a condição acompanha o id novo, também negada', (kind, before, after) => {
    const rename = { kind, from: 'a', to: 'b' };
    expect(renameInCondition({ kind: 'not', condition: before } as RuleCondition, rename)).toEqual({
      kind: 'not',
      condition: after,
    });
    expect(renameInCondition(before, { ...rename, from: 'outro' })).toEqual(before);
  });

  it('um item do inventário não é um item da campanha: nada o renomeia', () => {
    const rope: RuleCondition = { kind: 'carries_item', who: 'any_character', item: 'a' };
    expect(renameInCondition(rope, { kind: 'fact', from: 'a', to: 'b' })).toEqual(rope);
  });
});
