import type { Action, Campaign } from '@contract/api_responses';
import { hostCampaign } from '../../testing/fixtures';
import { addBeat, addFact, addLocation, addNpc, addResource, emptyCampaign } from './campaign-edit';
import { newTrigger, type Choices } from './rule-edit';
import { suggest, type SuggestContext } from './script-suggest';

let campaign: Campaign = emptyCampaign('c', 'C');
campaign = { ...campaign, locations: [] };
campaign = addLocation(campaign, 'Vila de Pedra');
campaign = addNpc(campaign, 'Bram');
campaign = addBeat(campaign, 'A cripta');
campaign = addBeat(campaign, 'O fim');
campaign = addFact(campaign, 'O altar está vivo');
campaign = addResource(campaign, 'Estresse');
campaign = addResource(campaign, 'Segredo');

const choices: Choices = {
  campaign,
  skills: ['lutar'],
  publicResources: ['MANA', 'ESTRESSE'],
  attributes: ['FOR'],
  items: ['punhos'],
};
const words = {
  skills: [{ value: 'lutar', label: 'Lutar' }],
  items: [{ value: 'punhos', label: 'Punhos' }],
  carried: [
    { value: 'Corda', label: 'Corda' }, // do kit inicial
    { value: 'punhos', label: 'Punhos' },
  ],
  attributes: [{ value: 'FOR', label: 'Força' }],
  resources: [
    { value: 'MANA', label: 'Mana' }, // do sistema
    { value: 'ESTRESSE', label: 'Estresse' },
    { value: 'SEGREDO', label: 'Segredo' },
  ],
};
const condition: SuggestContext = {
  accepts: 'condition',
  groups: true,
  choices,
  words,
  difficulties: ['normal'],
  actor: false,
  trigger: newTrigger('turn_end'),
};
const effect: SuggestContext = { ...condition, accepts: 'effect' };
const action: Action = {
  id: 'a',
  name: 'A',
  description: '',
  role: 'action',
  llm: false,
  param: 'npc',
  steps: [{ effect: 'move', to_location_id: null }],
};
const step: SuggestContext = {
  ...condition,
  accepts: 'step',
  trigger: undefined,
  actor: true,
  action,
};

const labels = (ctx: SuggestContext, query: string): string[] =>
  suggest(ctx, query).map((s) => s.label);
const first = (ctx: SuggestContext, query: string) => suggest(ctx, query)[0];

describe('sugestões de uma linha nova', () => {
  it('sem nada escrito, mostra todos os tipos de linha do lugar, com o motivo dos que não dá', () => {
    expect(labels(condition, '')).toContain('O grupo estiver num lugar');
    expect(labels(condition, '')).toContain('Um grupo: nenhuma destas');
    expect(labels(effect, '')).toContain('Pôr um recurso num valor');
    expect(labels(step, '')).toContain('Testar uma habilidade');
    expect(labels({ ...step, accepts: 'leaf' }, '')).not.toContain('Testar uma habilidade');

    const bare = { ...condition, choices: { ...choices, campaign: emptyCampaign('c', 'C') } };
    const npc = suggest(bare, '').find((s) => s.label === 'Um NPC estiver caído');
    expect(npc).toMatchObject({ reason: 'Ainda não há NPCs', piece: null });
  });

  it('acha pelo nome, sem acento nem ordem, e a linha já vem pronta', () => {
    expect(first(condition, 'pedra')).toMatchObject({
      label: 'o grupo estiver em Vila de Pedra',
      piece: { kind: 'at_location', location_id: 'vila-de-pedra' },
    });
    expect(first(condition, 'caido bram')?.piece).toEqual({ kind: 'npc_down', npc_id: 'bram' });
    expect(first(condition, 'lutar')?.piece).toMatchObject({
      kind: 'check_passed',
      skill_id: 'lutar',
    });
  });

  it('acha fato, humor, ponto do marco, item e atributo, com a frase que a linha vai ter', () => {
    expect(first(condition, 'hostil')).toMatchObject({
      label: 'Bram estiver hostil',
      piece: { kind: 'npc_hostile', npc_id: 'bram' },
    });
    expect(first(condition, 'altar revelado')).toMatchObject({
      label: 'o fato «O altar está vivo» já tiver sido revelado',
      piece: { kind: 'fact_revealed' },
    });
    expect(labels(condition, 'cripta')).toEqual(
      expect.arrayContaining([
        'o marco «A cripta» estiver concluído',
        'o marco «A cripta» estiver em andamento',
        'o marco «A cripta» tiver falhado',
      ]),
    );
    expect(first(condition, 'corda')?.piece).toEqual({
      kind: 'carries_item',
      who: 'any_character',
      item: 'Corda',
    });
    expect(first(condition, 'forca 3')).toMatchObject({
      label: 'algum personagem tiver Força de pelo menos 3',
      piece: { kind: 'attribute_at_least', who: 'any_character', attribute: 'FOR', value: 3 },
    });
  });

  it('com quem o evento afeta, item e atributo perguntam dessa pessoa, também com "não"', () => {
    const hit = { ...condition, actor: true };
    expect(first(hit, 'corda')).toMatchObject({
      label: 'essa pessoa carregar Corda',
      piece: { who: 'actor' },
    });
    expect(first(hit, 'nao corda')?.label).toBe('essa pessoa não carregar Corda');
    expect(first(hit, 'forca no maximo 2')?.piece).toMatchObject({
      kind: 'attribute_at_most',
      who: 'actor',
      value: 2,
    });
    expect(first(condition, 'nenhum corda')?.label).toBe('nenhum personagem carregar Corda');
  });

  it('um fato não se oferece como condição de si mesmo', () => {
    const own = { fact: campaign.facts[0]?.id };
    expect(labels({ ...condition, own }, 'altar')).toEqual([]);
  });

  it('"não" traz a condição negada', () => {
    expect(first(condition, 'nao estiver pedra')).toMatchObject({
      label: 'o grupo não estiver em Vila de Pedra',
      piece: { kind: 'not', condition: { kind: 'at_location', location_id: 'vila-de-pedra' } },
    });
  });

  it('o número do fim entra na linha: dado só em efeito, inteiro em condição', () => {
    expect(first(effect, 'dano 1d4')?.piece).toMatchObject({ effect: 'damage', amount: '1d4' });
    expect(first(condition, 'turno 5')?.piece).toEqual({ kind: 'turn_at_least', turn: 5 });
    expect(first(condition, 'estresse 3')?.piece).toMatchObject({ resource: 'ESTRESSE', value: 3 });
    expect(first(condition, 'estresse máximo 3')?.piece).toMatchObject({
      kind: 'resource_at_most',
      value: 3,
    });
  });

  it('os efeitos cobrem tudo o que a tela monta', () => {
    expect(first(effect, 'perde estresse 2')?.piece).toMatchObject({
      effect: 'change_resource',
      resource: 'ESTRESSE',
      by: '-2',
    });
    expect(first(effect, 'mana passa 4')?.piece).toMatchObject({
      effect: 'set_resource',
      resource: 'MANA',
      to: '4',
    });
    expect(first(effect, 'humor bram piora')?.piece).toMatchObject({
      effect: 'change_disposition',
      npc_id: 'bram',
      by: '-1',
    });
    expect(first(effect, 'recebe punhos')?.piece).toMatchObject({
      effect: 'give_item',
      item: 'punhos',
    });
    expect(first(effect, 'cripta falha')?.piece).toEqual({
      effect: 'fail_beat',
      beat_id: 'a-cripta',
    });
    expect(first(effect, 'altar')?.piece).toMatchObject({ effect: 'reveal_fact' });
    expect(first(effect, 'bram dano')?.piece).toMatchObject({ target: 'npc', npc_id: 'bram' });
  });

  it('numa ação, há o teste, o movimento e quem ela mira', () => {
    expect(first(step, 'testa lutar')?.piece).toMatchObject({
      effect: 'check',
      skill: 'lutar',
      difficulty: 'normal',
      on_pass: [],
      on_fail: [],
    });
    expect(first(step, 'vai pedra')?.piece).toEqual({
      effect: 'move',
      to_location_id: 'vila-de-pedra',
    });
    expect(first(step, 'alvo dano')?.piece).toMatchObject({ target: 'param' });
    expect(first(step, 'quem usa dano')?.piece).toMatchObject({ target: 'actor' });
    expect(labels({ ...step, accepts: 'leaf' }, 'testa lutar')).toEqual([]);
  });

  it('não oferece o que o servidor recusaria', () => {
    expect(labels(condition, 'segredo')).toEqual([]); // recurso escondido não entra em condição
    expect(first(effect, 'segredo')?.piece).toMatchObject({ resource: 'SEGREDO' }); // mudar pode
    expect(labels(effect, 'essa pessoa')).toEqual([]); // o turno acabar não afeta ninguém
    expect(labels({ ...condition, own: { beat: 'a-cripta' } }, 'cripta')).toEqual([]);
    expect(labels(effect, 'bram recebe punhos')).toEqual([]); // NPC não carrega itens
  });

  it('o que existe mas não cabe ali aparece com o motivo', () => {
    expect(suggest(condition, 'dar dano')).toEqual([
      { label: 'Dar dano', reason: 'É um efeito: vai no “então”', piece: null },
    ]);
    expect(suggest(effect, 'turno for tal')[0]?.reason).toContain('vai no “se”');
    expect(suggest(effect, 'alguem for curado')[0]?.reason).toContain('linha 1');
    expect(suggest(step, 'turno for tal')[0]?.reason).toContain('use um teste');
    expect(suggest({ ...condition, trigger: undefined }, 'dar dano')[0]?.reason).toContain(
      'Só vale numa regra',
    );
  });

  it('fundo demais não cabe grupo, e a ação cheia não aceita outro passo', () => {
    const group = suggest({ ...condition, groups: false }, 'grupo: nenhuma')[0];
    expect(group?.piece).toBeNull();
    expect(group?.reason).toContain('dois níveis');

    const full: Action = {
      ...action,
      steps: Array.from({ length: 16 }, () => action.steps[0]) as Action['steps'],
    };
    const only = suggest({ ...step, action: full }, 'dano');
    expect(only).toHaveLength(1);
    expect(only[0]).toMatchObject({ piece: null });
    expect(only[0]?.label).toContain('16');
  });

  it('um nome que termina em número se acha pelo nome, e o número também vale como quantia', () => {
    const rooms = Array.from({ length: 9 }, (_, i) => `Sala ${i + 1}`).reduce(
      (c, name) => addLocation(c, name),
      campaign,
    );
    const ctx = { ...condition, choices: { ...choices, campaign: rooms } };
    expect(first(ctx, 'sala 2')?.label).toBe('o grupo estiver em Sala 2');
    expect(first(ctx, 'sala 9')?.label).toBe('o grupo estiver em Sala 9');
    expect(first(ctx, 'turno 9')?.piece).toEqual({ kind: 'turn_at_least', turn: 9 });
  });

  it('a ação do anfitrião não testa habilidade, e a sugestão diz por quê', () => {
    const host = { ...step, actor: false, action: { ...action, role: 'host' as const } };
    for (const query of ['', 'testa lutar']) {
      const test = suggest(host, query).find((s) => /^testa/i.test(s.label));
      expect(test).toMatchObject({ piece: null });
      expect(test?.reason).toContain('anfitrião');
    }
  });

  it('a regra com 16 efeitos não aceita outro, mas ainda aceita condição', () => {
    expect(suggest({ ...effect, effects: 16 }, 'dano')).toEqual([
      expect.objectContaining({ piece: null, label: expect.stringContaining('16') }),
    ]);
    expect(first({ ...condition, effects: 16 }, 'pedra')?.piece).not.toBeNull();
    expect(first({ ...effect, effects: 15 }, 'dano')?.piece).not.toBeNull();
  });

  it('funciona na campanha de exemplo dos testes, sem nada quebrar', () => {
    const real = { ...condition, choices: { ...choices, campaign: hostCampaign } };
    for (const query of ['', 'a', '1', '1d6', 'xyz']) {
      expect(suggest(real, query).length).toBeLessThan(30);
    }
  });

  it('numa regra há o teste, por cada um que pode fazê-lo; num ramo, só o motivo de ele não caber', () => {
    expect(labels(effect, 'testa lutar')).toEqual([
      'cada personagem testa Lutar, com “se passar” e “se falhar”',
    ]);
    expect(labels({ ...effect, actor: true }, 'testa lutar')).toEqual([
      'essa pessoa testa Lutar, com “se passar” e “se falhar”',
      'cada personagem testa Lutar, com “se passar” e “se falhar”',
    ]);
    expect(first(effect, 'testa lutar')?.piece).toEqual({
      effect: 'check',
      target: 'each_character',
      skill: 'lutar',
      difficulty: 'normal',
      on_pass: [],
      on_fail: [],
    });
    expect(labels(effect, '')).toContain('Testar uma habilidade');
    const branch: SuggestContext = {
      ...effect,
      accepts: 'branch',
      actor: true,
      tester: 'each_character',
    };
    expect(labels(branch, '')).not.toContain('Testar uma habilidade');
    expect(suggest(branch, 'testar')).toEqual([
      {
        label: 'Testar uma habilidade',
        reason: 'Um teste não cabe dentro de outro',
        piece: null,
      },
    ]);
  });

  it('no ramo de um teste, o alvo de sempre é quem testou', () => {
    const branch: SuggestContext = {
      ...effect,
      accepts: 'branch',
      actor: true,
      tester: 'each_character',
    };
    expect(first(branch, 'dano 1d4')).toMatchObject({
      label: 'quem testou sofre 1d4 de dano',
      piece: { target: 'actor', amount: '1d4' },
    });
  });

  it('escrever a frase na ordem acha os efeitos, mesmo num sistema de muitas habilidades', () => {
    const skills = Array.from({ length: 9 }, (_, i) => ({ value: `h${i}`, label: `Saber ${i}` }));
    const many = { ...effect, words: { ...words, skills } };
    const found = labels(many, 'cada personagem');
    expect(found.filter((l) => l.includes('testa'))).toHaveLength(1);
    expect(found).toContain('cada personagem sofre 1 de dano');
    expect(labels(many, 'testa').length).toBeGreaterThan(5);
  });

  it('quem testou não tem humor quando é sempre um personagem; pode ter quando é quem o evento afetou', () => {
    const branch = (tester: 'actor' | 'each_character'): SuggestContext => ({
      ...effect,
      accepts: 'branch',
      actor: true,
      tester,
    });
    const mood = 'o humor de quem testou com o grupo melhora em 1';
    expect(labels(branch('each_character'), 'humor')).not.toContain(mood);
    expect(labels(branch('actor'), 'humor')).toContain(mood);
  });
});
