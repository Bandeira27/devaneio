import type { Campaign } from '@contract/api_responses';
import { hostCampaign } from '../../testing/fixtures';
import { removeItem, renameId, resource } from './campaign-edit';
import {
  TRIGGERS,
  addRule,
  carriable,
  conditionChoices,
  effectChoices,
  asLine,
  fromLine,
  fromMeasure,
  isMeasure,
  measureOf,
  hasActor,
  magnitude,
  newCondition,
  newEffect,
  newTrigger,
  ofWho,
  signOf,
  targetChoices,
  targetProblem,
  targetValue,
  triggerKind,
  withSign,
  withTarget,
  type Choices,
  type MeasureCondition,
  type Trigger,
} from './rule-edit';

const choices: Choices = {
  campaign: { ...hostCampaign, resources: [resource('ESTRESSE', 'Estresse')] },
  skills: ['lutar'],
  publicResources: ['ESTRESSE'],
  attributes: ['FOR'],
  items: ['adaga'],
};

/** Os eventos que afetam alguém, como o servidor os manda em `RulesView.events_with_actor`. */
const ACTOR_EVENTS = ['check', 'damage', 'heal', 'item_gained', 'item_lost', 'resource_changed'];

describe('regra montada por lacunas', () => {
  it('cada tipo de gatilho vira um gatilho do mesmo tipo, e só os que afetam alguém têm "essa pessoa"', () => {
    for (const { kind } of TRIGGERS) {
      expect(triggerKind(newTrigger(kind))).toBe(kind);
    }
    expect(hasActor(newTrigger('damage'), ACTOR_EVENTS)).toBe(true);
    expect(hasActor(newTrigger('item'), ACTOR_EVENTS)).toBe(true);
    expect(hasActor(newTrigger('move'), ACTOR_EVENTS)).toBe(false);
    expect(hasActor(newTrigger('turn_end'), ACTOR_EVENTS)).toBe(false);
    expect(hasActor(newTrigger('reveal'), ACTOR_EVENTS)).toBe(false);
    expect(hasActor(newTrigger('beat'), ACTOR_EVENTS)).toBe(false);
    expect(triggerKind({ event: 'item_lost', item: null })).toBe('item');
    expect(triggerKind({ event: 'beat_failed', beat_id: null })).toBe('beat');
    expect(triggerKind({ event: 'beat_activated', beat_id: null })).toBe('beat');
    expect(triggerKind(newTrigger('talk'))).toBe('talk');
  });

  it('uma condição negada é uma linha com "não"; uma combinação não vira linha', () => {
    const at = { kind: 'at_location' as const, location_id: 'vila' };
    expect(asLine(at)).toEqual({ condition: at, negated: false });
    expect(asLine({ kind: 'not', condition: at })).toEqual({ condition: at, negated: true });
    expect(fromLine({ condition: at, negated: true })).toEqual({ kind: 'not', condition: at });
    expect(asLine({ kind: 'any', of: [at] })).toBeNull();
    expect(asLine({ kind: 'not', condition: { kind: 'all', of: [at] } })).toBeNull();
  });

  it('a condição de recurso olha "essa pessoa" quando o gatilho afeta alguém, senão algum personagem', () => {
    expect(newCondition('resource', choices, true).condition).toMatchObject({
      who: 'actor',
      resource: 'ESTRESSE',
    });
    expect(newCondition('resource', choices, false).condition).toMatchObject({
      who: 'any_character',
    });
    expect(newCondition('check_passed', choices, false).condition).toEqual({
      kind: 'check_passed',
      skill_id: 'lutar',
      location_id: null,
    });
  });

  it('recurso e atributo são a mesma linha: trocar um pelo outro troca o tipo da condição', () => {
    const { condition } = newCondition('resource', choices, false);
    expect(isMeasure(condition)).toBe(true);
    const fe = measureOf(condition as MeasureCondition);
    const force = fromMeasure({ ...fe, stat: 'FOR', attribute: true, most: true, value: 3 });
    expect(force).toEqual({
      kind: 'attribute_at_most',
      who: 'any_character',
      attribute: 'FOR',
      value: 3,
    });
    expect(fromMeasure({ ...measureOf(force), stat: 'ESTRESSE', attribute: false })).toEqual({
      kind: 'resource_at_most',
      who: 'any_character',
      npc_id: null,
      resource: 'ESTRESSE',
      value: 3,
    });
  });

  it('atributo de NPC não existe no contrato: a linha o guarda sem perder o que se escolheu', () => {
    const force = { stat: 'FOR', attribute: true, most: false, value: 2 };
    const wrong = fromMeasure({ ...force, who: 'npc', npc_id: 'ferreiro' });
    expect(wrong).toMatchObject({ kind: 'resource_at_least', npc_id: 'ferreiro', resource: 'FOR' });
    const back = fromMeasure({ ...force, who: 'every_character', npc_id: null });
    expect(back).toMatchObject({ kind: 'attribute_at_least', attribute: 'FOR', value: 2 });
  });

  it('sem recurso que todos veem, a condição de número nasce num atributo', () => {
    const bare = { ...choices, publicResources: [] };
    expect(newCondition('resource', bare, true).condition).toMatchObject({
      kind: 'attribute_at_least',
      who: 'actor',
    });
    expect(conditionChoices(bare).every((c) => c.reason === '')).toBe(true);
  });

  it('dá para carregar os itens do kit inicial e os do sistema, sem repetir', () => {
    const campaign = { ...hostCampaign, starting_kit: ['Corda', 'adaga', 'Corda'] };
    expect(carriable(campaign, ['adaga', 'arco'])).toEqual(['Corda', 'adaga', 'arco']);
  });

  it('o efeito padrão vale para o gatilho: "essa pessoa" só com quem afetar; humor vai para um NPC', () => {
    expect(newEffect('damage', choices, true)).toMatchObject({ target: 'actor', amount: '1' });
    expect(newEffect('damage', choices, false)).toMatchObject({ target: 'each_character' });
    expect(newEffect('change_disposition', choices, true)).toMatchObject({
      target: 'npc',
      npc_id: 'ferreiro',
    });
    const noNpcs = { ...choices, campaign: { ...choices.campaign, npcs: [] } };
    expect(newEffect('change_disposition', noNpcs, true)).toMatchObject({ target: 'npcs_here' });
  });

  it('o efeito novo usa o NPC, o marco ou o fato que o gatilho já nomeia, e o primeiro da lista sem isso', () => {
    const talkVael: Trigger = { event: 'talk', npc_id: 'monge', topic_id: null, passed: null };
    expect(newEffect('change_disposition', choices, true, talkVael)).toMatchObject({
      target: 'npc',
      npc_id: 'monge',
    });
    const anyone: Trigger = { event: 'talk', npc_id: null, topic_id: null, passed: null };
    expect(newEffect('change_disposition', choices, true, anyone)).toMatchObject({
      npc_id: 'ferreiro',
    });
    const beatDone: Trigger = { event: 'beat_done', beat_id: 'altar' };
    expect(newEffect('beat', choices, false, beatDone)).toMatchObject({ beat_id: 'altar' });
    expect(newEffect('beat', choices, false)).toMatchObject({ beat_id: 'chegada' });
    const revealed: Trigger = { event: 'reveal', fact_id: 'poco' };
    expect(newEffect('reveal_fact', choices, false, revealed)).toMatchObject({ fact_id: 'poco' });
    expect(newEffect('reveal_fact', choices, false)).toMatchObject({ fact_id: 'culto' });
  });

  it('os alvos dizem por que não valem, como o servidor confere', () => {
    const mood = newEffect('change_disposition', choices, false);
    const item = newEffect('item', choices, false);
    const reasons = (e: typeof mood, actor: boolean) =>
      Object.fromEntries(targetChoices(e, actor, choices.campaign).map((t) => [t.value, t.reason]));
    expect(reasons(mood, false)).toMatchObject({
      actor: 'Este gatilho não afeta ninguém',
      each_character: 'Personagem não tem humor',
      npcs_here: '',
      'npc:ferreiro': '',
    });
    expect(reasons(item, true)).toMatchObject({
      actor: '',
      npcs_here: 'NPC não carrega itens',
      'npc:ferreiro': 'NPC não carrega itens',
    });
    const onActor = newEffect('damage', choices, true);
    expect(targetProblem(onActor, false, choices.campaign)).toBe('Este gatilho não afeta ninguém');
    expect(targetProblem(onActor, true, choices.campaign)).toBe('');
  });

  it('trocar o alvo pela lacuna põe e tira o NPC junto', () => {
    const effect = newEffect('damage', choices, false);
    const onBram = withTarget(effect, 'npc:ferreiro');
    expect(onBram).toMatchObject({ target: 'npc', npc_id: 'ferreiro' });
    expect(targetValue(onBram)).toBe('npc:ferreiro');
    expect(withTarget(onBram, 'npcs_here')).toMatchObject({ target: 'npcs_here', npc_id: null });
  });

  it('o sentido de uma quantia mora no sinal, com parênteses numa conta', () => {
    expect([signOf('5'), signOf('-5'), signOf(' -(FOR + 1)')]).toEqual([1, -1, -1]);
    expect(magnitude('-(FOR + 1)')).toBe('FOR + 1');
    expect(magnitude('-5')).toBe('5');
    expect(withSign('5', -1)).toBe('-5');
    expect(withSign('FOR + 1', -1)).toBe('-(FOR + 1)');
    expect(withSign('-(FOR + 1)', 1)).toBe('FOR + 1');
    expect(withSign('1d4', -1)).toBe('-1d4');
    expect(withSign('', -1)).toBe('');
  });
});

describe('regras na campanha', () => {
  it('uma regra nova ganha o id do nome sem repetir o sistema, e começa com um efeito', () => {
    const c = addRule(choices.campaign, choices, ['nova-regra']);
    const rule = c.rules.at(-1);
    expect(rule?.id).toBe('nova-regra-2');
    expect(rule?.on).toEqual({ event: 'move', to_location_id: null, from_location_id: null });
    expect(rule?.do).toEqual([
      {
        effect: 'change_resource',
        target: 'each_character',
        npc_id: null,
        resource: 'ESTRESSE',
        by: '1',
      },
    ]);
    const bare = addRule(
      { ...hostCampaign, resources: [] },
      { skills: [], publicResources: [], attributes: [], items: [] },
    );
    expect(bare.rules.at(-1)?.do[0]).toMatchObject({ effect: 'damage', amount: '1' });
  });

  it('renomear uma regra leva junto a confirmação de ciclo que a cita; remover a tira', () => {
    const base: Campaign = addRule(choices.campaign, choices);
    const withAck: Campaign = {
      ...base,
      rules: base.rules.map((r) => ({ ...r, cycle_ack: { cycle: [r.id], reason: 'para' } })),
    };
    const renamed = renameId(withAck, 'rule', 'nova-regra', 'estafa');
    expect(renamed.rules[0]?.id).toBe('estafa');
    expect(renamed.rules[0]?.cycle_ack?.cycle).toEqual(['estafa']);
    expect(removeItem(withAck, 'rule', 'nova-regra').rules).toEqual([]);
  });

  it('o efeito novo nasce como o servidor o aceita: dano com fonte, item com o primeiro item', () => {
    expect(newEffect('damage', choices, false)).toMatchObject({ source: 'regra' });
    expect(newEffect('heal', choices, false)).toMatchObject({ source: 'regra' });
    expect(newEffect('item', choices, false)).toMatchObject({ item: 'adaga' });
  });

  it('o que não tem o que citar vem com o motivo, em vez de nascer com erro', () => {
    const empty: Choices = {
      campaign: { ...hostCampaign, npcs: [], beats: [], facts: [], resources: [] },
      skills: [],
      publicResources: [],
      attributes: [],
      items: [],
    };
    const reasons = (list: { kind: string; reason: string }[]) =>
      Object.fromEntries(list.map((c) => [c.kind, c.reason]));
    expect(reasons(conditionChoices(empty))).toMatchObject({
      at_location: '',
      npc_down: 'Ainda não há NPCs',
      npc_hostile: 'Ainda não há NPCs',
      beat_done: 'Ainda não há marcos',
      beat_failed: 'Ainda não há marcos',
      fact_revealed: 'Ainda não há fatos',
      carries_item: 'Não há itens no sistema nem no kit inicial',
      check_passed: 'O sistema não tem habilidades',
      resource: 'Ainda não há recurso que todos veem',
    });
    expect(reasons(effectChoices(empty))).toMatchObject({
      damage: '',
      change_resource: 'Ainda não há recursos',
      item: 'O sistema não tem itens',
      reveal_fact: 'Ainda não há fatos',
      beat: 'Ainda não há marcos',
    });
    expect(conditionChoices(choices).every((c) => c.reason === '')).toBe(true);
  });

  it('uma conta que só começa por menos não é a negação dela inteira', () => {
    expect(signOf('-5 + FOR')).toBe(1);
    expect(magnitude('-5 + FOR')).toBe('-5 + FOR');
    expect(signOf('-(a) + (b)')).toBe(1);
    expect(magnitude('-(a) + (b)')).toBe('-(a) + (b)');
    expect(signOf('-((FOR + 1) * 2)')).toBe(-1);
    expect(magnitude('-((FOR + 1) * 2)')).toBe('(FOR + 1) * 2');
  });
});

describe('ofWho', () => {
  it('contrai a preposição como o português pede', () => {
    expect(ofWho('o alvo escolhido')).toBe('do alvo escolhido');
    expect(ofWho('a pessoa')).toBe('da pessoa');
    expect(ofWho('essa pessoa')).toBe('dessa pessoa');
    expect(ofWho('quem usa')).toBe('de quem usa');
    expect(ofWho('cada personagem')).toBe('de cada personagem');
    expect(ofWho('Bram')).toBe('de Bram');
  });
});
