import type { Campaign, Rule } from '@contract/api_responses';
import { defaultCondition, freeId, freshName, type Own } from './campaign-edit';
import type { RuleCondition } from './references';

/**
 * A regra "quando… então…" montada por lacunas, como funções puras: o que cada lacuna oferece, a peça padrão de cada
 * tipo e o que não vale mais quando outra lacuna muda. Quem confere de verdade é o servidor; aqui só se evita oferecer o
 * que ele recusaria (e se marca o que ficou para trás).
 */

/** O "quando" de uma regra. */
export type Trigger = Rule['on'];
/** O que cabe no "então" e no "senão" de uma regra: um efeito ou um teste. */
export type RuleStep = Rule['do'][number];
/** Um teste pedido pela regra: quem testa, a habilidade, a dificuldade e os efeitos de cada ramo. */
export type RuleCheck = Extract<RuleStep, { effect: 'check' }>;
/** Quem um teste de regra manda testar; dentro dos ramos, é quem "quem testou" pode ser. */
export type Tester = RuleCheck['target'];
/** Um efeito: o que cabe também dentro do ramo de um teste. */
export type Effect = Exclude<RuleStep, { effect: 'check' }>;
/** Sobre quem um efeito age. */
export type Target = Extract<Effect, { target: unknown }>['target'];

/**
 * O gatilho afeta alguém, e então "essa pessoa" vale nas condições e nos efeitos? `events` são os eventos que o
 * servidor diz que afetam alguém (`RulesView.events_with_actor`): o app não tem cópia dessa lista.
 */
export function hasActor(trigger: Trigger, events: readonly string[]): boolean {
  return events.includes(trigger.event);
}

/** Os tipos de gatilho que a primeira lacuna oferece (item e marco juntam os eventos parecidos). */
export type TriggerKind =
  | 'move'
  | 'check'
  | 'damage'
  | 'heal'
  | 'resource_changed'
  | 'item'
  | 'turn_end'
  | 'beat'
  | 'reveal'
  | 'talk';

/** Cada tipo de gatilho: o texto no menu e o começo da frase ("o grupo for para"). */
export const TRIGGERS: readonly { kind: TriggerKind; label: string; head: string }[] = [
  { kind: 'move', label: 'O grupo for para um lugar', head: 'o grupo for para' },
  { kind: 'check', label: 'Alguém fizer um teste', head: 'alguém fizer um teste de' },
  { kind: 'damage', label: 'Alguém sofrer dano', head: 'alguém sofrer dano' },
  { kind: 'heal', label: 'Alguém for curado', head: 'alguém for curado' },
  { kind: 'resource_changed', label: 'Alguém ganhar ou perder um recurso', head: 'alguém' },
  { kind: 'item', label: 'Alguém receber ou perder um item', head: 'alguém' },
  { kind: 'turn_end', label: 'O turno acabar', head: 'o turno acabar' },
  { kind: 'beat', label: 'Um marco começar, terminar ou falhar', head: 'o marco' },
  { kind: 'reveal', label: 'Um fato for revelado', head: 'o fato' },
  { kind: 'talk', label: 'Alguém falar com um NPC', head: 'alguém falar com' },
];

/** O tipo de um gatilho. */
export function triggerKind(trigger: Trigger): TriggerKind {
  switch (trigger.event) {
    case 'item_gained':
    case 'item_lost':
      return 'item';
    case 'beat_activated':
    case 'beat_done':
    case 'beat_failed':
      return 'beat';
    default:
      return trigger.event;
  }
}

/** O gatilho de um tipo, sem filtro (vale para qualquer lugar, recurso, marco...). */
export function newTrigger(kind: TriggerKind): Trigger {
  switch (kind) {
    case 'move':
      return { event: 'move', to_location_id: null, from_location_id: null };
    case 'check':
      return { event: 'check', skill_id: null, passed: null };
    case 'damage':
      return { event: 'damage' };
    case 'heal':
      return { event: 'heal' };
    case 'resource_changed':
      return { event: 'resource_changed', resource: null, direction: null };
    case 'item':
      return { event: 'item_gained', item: null };
    case 'turn_end':
      return { event: 'turn_end' };
    case 'beat':
      return { event: 'beat_done', beat_id: null };
    case 'reveal':
      return { event: 'reveal', fact_id: null };
    case 'talk':
      return { event: 'talk', npc_id: null, topic_id: null, passed: null };
  }
}

// --- condições -------------------------------------------------------------------------

/** O tipo de condição que o "se" oferece numa linha (uma negação simples fica na mesma linha). */
export type ConditionKind =
  | 'at_location'
  | 'npc_down'
  | 'npc_hostile'
  | 'beat_done'
  | 'beat_active'
  | 'beat_failed'
  | 'fact_revealed'
  | 'carries_item'
  | 'turn_at_least'
  | 'check_passed'
  | 'resource';

/** Os tipos de condição, como o botão "+ condição" os oferece. */
export const CONDITIONS: readonly { kind: ConditionKind; label: string }[] = [
  { kind: 'at_location', label: 'O grupo estiver num lugar' },
  { kind: 'npc_down', label: 'Um NPC estiver caído' },
  { kind: 'npc_hostile', label: 'Um NPC estiver hostil' },
  { kind: 'beat_done', label: 'Um marco estiver concluído' },
  { kind: 'beat_active', label: 'Um marco estiver em andamento' },
  { kind: 'beat_failed', label: 'Um marco tiver falhado' },
  { kind: 'fact_revealed', label: 'Um fato já tiver sido revelado' },
  { kind: 'carries_item', label: 'Alguém carregar um item' },
  { kind: 'turn_at_least', label: 'O turno for tal' },
  { kind: 'check_passed', label: 'Alguém tiver passado num teste' },
  { kind: 'resource', label: 'Alguém tiver um tanto de um recurso ou atributo' },
];

/** Uma condição simples (sem `any`, `all` nem `not`). */
export type SimpleCondition = Exclude<RuleCondition, { kind: 'any' | 'all' | 'not' }>;

/**
 * Uma linha do "se": a condição simples, e se ela vem negada (`not` em volta dela). As combinações (`any`, `all`,
 * `not` de combinação) são grupos da árvore de `condition-tree.ts`.
 */
export interface ConditionLine {
  condition: SimpleCondition;
  negated: boolean;
}

/** A condição como linha, ou `null` se é uma combinação. */
export function asLine(condition: RuleCondition): ConditionLine | null {
  if (condition.kind === 'not') {
    const inner = condition.condition;
    return isSimple(inner) ? { condition: inner, negated: true } : null;
  }
  return isSimple(condition) ? { condition, negated: false } : null;
}

/** A linha de volta como condição (negada, dentro de `not`). */
export function fromLine(line: ConditionLine): RuleCondition {
  return line.negated ? { kind: 'not', condition: line.condition } : line.condition;
}

function isSimple(condition: RuleCondition): condition is SimpleCondition {
  return condition.kind !== 'any' && condition.kind !== 'all' && condition.kind !== 'not';
}

/** As condições que comparam um número de alguém: um recurso ou um atributo, na mesma linha da tela. */
export type MeasureCondition = Extract<
  SimpleCondition,
  { kind: 'resource_at_least' | 'resource_at_most' | 'attribute_at_least' | 'attribute_at_most' }
>;

/** Uma condição de número como a linha a mostra: de quem, o quê (recurso ou atributo) e o limite. */
export interface Measure {
  who: 'actor' | 'any_character' | 'every_character' | 'npc';
  npc_id: string | null;
  stat: string;
  /** `stat` é um atributo do sistema? Senão, é um recurso. */
  attribute: boolean;
  most: boolean;
  value: number;
}

/** A condição compara um número (de recurso ou de atributo)? */
export function isMeasure(condition: SimpleCondition): condition is MeasureCondition {
  return 'resource' in condition || 'attribute' in condition;
}

/** A condição de número como a linha a mostra. */
export function measureOf(c: MeasureCondition): Measure {
  const most = c.kind === 'resource_at_most' || c.kind === 'attribute_at_most';
  return 'attribute' in c
    ? { who: c.who, npc_id: null, stat: c.attribute, attribute: true, most, value: c.value }
    : {
        who: c.who,
        npc_id: c.npc_id ?? null,
        stat: c.resource,
        attribute: false,
        most,
        value: c.value,
      };
}

/**
 * O contrário de `measureOf`. O contrato não tem condição sobre atributo de NPC (os jogadores não o veem): enquanto a linha
 * junta os dois, ela fica como de recurso, que o servidor recusa, e a tela diz por quê.
 */
export function fromMeasure(m: Measure): MeasureCondition {
  const { who, npc_id, stat, attribute, most, value } = m;
  return who !== 'npc' && attribute
    ? { kind: most ? 'attribute_at_most' : 'attribute_at_least', who, attribute: stat, value }
    : { kind: most ? 'resource_at_most' : 'resource_at_least', who, npc_id, resource: stat, value };
}

/** O que a regra precisa saber da campanha para oferecer escolhas: quem existe e o que se pode citar. */
export interface Choices {
  campaign: Campaign;
  /** As habilidades do sistema. */
  skills: readonly string[];
  /** Os recursos que todos veem (só eles entram em gatilho, condição e conta). */
  publicResources: readonly string[];
  /** Os atributos do sistema. */
  attributes: readonly string[];
  /** Os itens que o sistema conhece (para dar ou tirar). */
  items: readonly string[];
}

/** O tipo de condição ou de efeito, e o motivo de não dar para acrescentá-lo agora (não há o que citar), ou `''`. */
export interface KindChoice<K> {
  kind: K;
  label: string;
  reason: string;
}

/** Os itens que um personagem pode carregar: os do sistema e os do kit inicial da campanha, sem repetir. */
export function carriable(campaign: Campaign, items: readonly string[]): string[] {
  return [...new Set([...campaign.starting_kit, ...items])];
}

/**
 * As condições que dá para acrescentar: a que cita um tipo de item que a campanha não tem vem com o motivo. O marco ou o
 * fato dono da lista (`own`) não conta como um para citar.
 */
export function conditionChoices(choices: Choices, own: Own = {}): KindChoice<ConditionKind>[] {
  const { campaign } = choices;
  const none = (
    list: readonly { id: string }[],
    mine: string | undefined,
    many: string,
    other: string,
  ): string =>
    list.some((x) => x.id !== mine)
      ? ''
      : mine
        ? `Ainda não há outro ${other}`
        : `Ainda não há ${many}`;
  const npcs = none(campaign.npcs, undefined, 'NPCs', 'NPC');
  const beats = none(campaign.beats, own.beat, 'marcos', 'marco');
  const missing: Partial<Record<ConditionKind, string>> = {
    npc_down: npcs,
    npc_hostile: npcs,
    beat_done: beats,
    beat_active: beats,
    beat_failed: beats,
    fact_revealed: none(campaign.facts, own.fact, 'fatos', 'fato'),
    carries_item:
      carriable(campaign, choices.items).length === 0
        ? 'Não há itens no sistema nem no kit inicial'
        : '',
    check_passed: choices.skills.length === 0 ? 'O sistema não tem habilidades' : '',
    resource:
      choices.publicResources.length + choices.attributes.length === 0
        ? 'Ainda não há recurso que todos veem'
        : '',
  };
  return CONDITIONS.map((c) => ({ ...c, reason: missing[c.kind] ?? '' }));
}

/** Os efeitos que dá para acrescentar: o que cita um tipo de item que a campanha não tem vem com o motivo. */
export function effectChoices(choices: Choices): KindChoice<EffectKind>[] {
  const { campaign } = choices;
  const noResource = campaign.resources.length + choices.publicResources.length === 0;
  const missing: Partial<Record<EffectKind, string>> = {
    change_resource: noResource ? 'Ainda não há recursos' : '',
    set_resource: noResource ? 'Ainda não há recursos' : '',
    item: choices.items.length === 0 ? 'O sistema não tem itens' : '',
    reveal_fact: campaign.facts.length === 0 ? 'Ainda não há fatos' : '',
    beat: campaign.beats.length === 0 ? 'Ainda não há marcos' : '',
  };
  return EFFECTS.map((e) => ({ ...e, reason: missing[e.kind] ?? '' }));
}

/**
 * A condição padrão de um tipo: a mesma dos marcos e fatos (`defaultCondition`), sobre "essa pessoa" nas que perguntam algo
 * de alguém, quando o gatilho afeta alguém. Nunca nasce apontando para o dono da lista (`own`).
 */
export function newCondition(
  kind: ConditionKind,
  choices: Choices,
  actor: boolean,
  own: Own = {},
): ConditionLine {
  const { campaign, skills, publicResources, attributes } = choices;
  const number = publicResources.length > 0 ? 'resource_at_least' : 'attribute_at_least';
  const base = defaultCondition(kind === 'resource' ? number : kind, campaign, {
    skills,
    resources: publicResources,
    attributes,
    items: carriable(campaign, choices.items),
    own,
  });
  const condition: SimpleCondition = 'who' in base && actor ? { ...base, who: 'actor' } : base;
  return { condition, negated: false };
}

// --- efeitos ---------------------------------------------------------------------------

/** O tipo de efeito que o "então" oferece. */
export type EffectKind =
  | 'change_resource'
  | 'set_resource'
  | 'damage'
  | 'heal'
  | 'change_disposition'
  | 'item'
  | 'reveal_fact'
  | 'beat';

/** Os tipos de efeito, como o botão "+ efeito" os oferece. */
export const EFFECTS: readonly { kind: EffectKind; label: string }[] = [
  { kind: 'change_resource', label: 'Ganhar ou perder um recurso' },
  { kind: 'set_resource', label: 'Pôr um recurso num valor' },
  { kind: 'damage', label: 'Dar dano' },
  { kind: 'heal', label: 'Curar' },
  { kind: 'change_disposition', label: 'Mudar o humor de um NPC' },
  { kind: 'item', label: 'Dar ou tirar um item' },
  { kind: 'reveal_fact', label: 'Revelar um fato' },
  { kind: 'beat', label: 'Mover um marco' },
];

/** O tipo de um efeito. */
export function effectKind(effect: Effect): EffectKind {
  switch (effect.effect) {
    case 'give_item':
    case 'take_item':
      return 'item';
    case 'activate_beat':
    case 'complete_beat':
    case 'fail_beat':
      return 'beat';
    default:
      return effect.effect;
  }
}

/**
 * O efeito padrão de um tipo: sobre "essa pessoa" se há, senão cada personagem. O que precisa de um NPC, um marco ou
 * um fato (o humor, o marco, a revelação) usa o que o gatilho já nomeia e, sem isso, o primeiro da lista.
 */
export function newEffect(
  kind: EffectKind,
  choices: Choices,
  actor: boolean,
  trigger?: Trigger,
): Effect {
  const { campaign } = choices;
  const target: Target = actor ? 'actor' : 'each_character';
  const named = trigger === undefined ? {} : namedBy(trigger);
  const firstNpc = named.npc ?? campaign.npcs[0]?.id;
  const resource = campaign.resources[0]?.id ?? choices.publicResources[0] ?? '';
  switch (kind) {
    case 'change_resource':
      return { effect: kind, target, npc_id: null, resource, by: '1' };
    case 'set_resource':
      return { effect: kind, target, npc_id: null, resource, to: '0' };
    case 'damage':
    case 'heal':
      return { effect: kind, target, npc_id: null, amount: '1', source: 'regra' }; // o padrão do servidor
    case 'change_disposition':
      return firstNpc === undefined
        ? { effect: kind, target: 'npcs_here', npc_id: null, by: '1' }
        : { effect: kind, target: 'npc', npc_id: firstNpc, by: '1' };
    case 'item':
      return { effect: 'give_item', target, npc_id: null, item: choices.items[0] ?? '' };
    case 'reveal_fact':
      return { effect: kind, fact_id: named.fact ?? campaign.facts[0]?.id ?? '' };
    case 'beat':
      return { effect: 'complete_beat', beat_id: named.beat ?? campaign.beats[0]?.id ?? '' };
  }
}

/** O NPC, o marco e o fato que um gatilho nomeia (os que ele deixa em "qualquer um" não entram). */
function namedBy(trigger: Trigger): { npc?: string; beat?: string; fact?: string } {
  switch (trigger.event) {
    case 'talk':
      return trigger.npc_id ? { npc: trigger.npc_id } : {};
    case 'beat_activated':
    case 'beat_done':
    case 'beat_failed':
      return trigger.beat_id ? { beat: trigger.beat_id } : {};
    case 'reveal':
      return trigger.fact_id ? { fact: trigger.fact_id } : {};
    default:
      return {};
  }
}

/** Uma escolha de alvo: o valor da lacuna (`npc:<id>` para um NPC), o texto e, se não vale, o motivo. */
export interface TargetChoice {
  value: string;
  label: string;
  reason: string;
}

/** O valor da lacuna de alvo de um efeito (`actor`, `each_character`, `npc:bram`...). */
export function targetValue(effect: Effect): string {
  if (!('target' in effect)) {
    return '';
  }
  return effect.target === 'npc' ? `npc:${effect.npc_id ?? ''}` : effect.target;
}

/** O efeito com outro alvo, a partir do valor da lacuna. */
export function withTarget(effect: Effect, value: string): Effect {
  if (!('target' in effect)) {
    return effect;
  }
  return value.startsWith('npc:')
    ? { ...effect, target: 'npc', npc_id: value.slice(4) }
    : { ...effect, target: value as Target, npc_id: null };
}

/**
 * O lugar de um efeito dentro de uma ação própria: quem usa ("quem usa" no lugar de "essa pessoa", só se a ação é de um
 * personagem) e o que o jogador escolhe (`param`, o "alvo escolhido").
 */
export interface ActionScope {
  role: 'action' | 'host';
  param: 'npc' | 'character' | 'location' | null;
}

/**
 * Os alvos de um efeito, com o motivo dos que não valem: "essa pessoa" só quando o gatilho afeta alguém; humor só de
 * NPC; item só de personagem. O mesmo que `rules/rule_check.py` confere.
 */
export function targetChoices(
  effect: Effect,
  actor: boolean,
  campaign: Campaign,
  scope: ActionScope | null = null,
  tester: Tester | null = null,
): TargetChoice[] {
  const kind = effectKind(effect);
  const reason = (value: string): string => {
    if (value === 'actor' && !actor) {
      return scope === null ? NOBODY : 'A ação do anfitrião não tem quem a use';
    }
    if (value === 'param') {
      if (scope?.param === null || scope?.param === undefined) {
        return 'A ação não pede um alvo';
      }
      if (scope.param === 'location') {
        return 'Um local não recebe efeito';
      }
      if (kind === 'change_disposition' && scope.param === 'character') {
        return 'Personagem não tem humor';
      }
      if (kind === 'item' && scope.param === 'npc') {
        return 'NPC não carrega itens';
      }
    }
    const character =
      value === 'each_character' || (value === 'actor' && tester === 'each_character');
    if (kind === 'change_disposition' && character) {
      return 'Personagem não tem humor';
    }
    if (kind === 'item' && (value === 'npcs_here' || value.startsWith('npc:'))) {
      return 'NPC não carrega itens';
    }
    return '';
  };
  return [
    {
      value: 'actor',
      label: tester !== null ? 'quem testou' : scope === null ? 'essa pessoa' : 'quem usa',
    },
    ...(scope === null ? [] : [{ value: 'param', label: 'o alvo escolhido' }]),
    { value: 'each_character', label: 'cada personagem' },
    { value: 'npcs_here', label: 'cada NPC do local' },
    ...campaign.npcs.map((n) => ({ value: `npc:${n.id}`, label: n.name || n.id })),
  ].map((c) => ({ ...c, reason: reason(c.value) }));
}

/** Por que "essa pessoa" não vale. */
const NOBODY = 'Este gatilho não afeta ninguém';

/**
 * A preposição diante de quem: "dessa pessoa", "do alvo escolhido", "de cada personagem", "de Bram". Mesma regra de
 * `_of` em `backend/src/devaneio/rules/phrases.py`: mudou lá, mude aqui.
 */
export function ofWho(who: string): string {
  for (const [article, contracted] of [
    ['essa ', 'dessa '],
    ['o ', 'do '],
    ['a ', 'da '],
  ] as const) {
    if (who.startsWith(article)) {
      return contracted + who.slice(article.length);
    }
  }
  return `de ${who}`;
}

/** Quem pode fazer o teste de uma regra: quem o evento afeta (se afeta alguém) ou cada personagem. */
export function testerChoices(actor: boolean): TargetChoice[] {
  return [
    { value: 'actor', label: 'essa pessoa', reason: actor ? '' : NOBODY },
    { value: 'each_character', label: 'cada personagem', reason: '' },
  ];
}

/** Um teste novo, sem nada nos ramos. */
export function newCheck(
  target: RuleCheck['target'],
  skill: string,
  difficulties: readonly string[],
): RuleCheck {
  return {
    effect: 'check',
    target,
    skill,
    difficulty: difficulties[0] ?? '',
    on_pass: [],
    on_fail: [],
  };
}

/** Quantos efeitos a regra tem para o teto do servidor: os do "então" e do "senão", com os testes e os ramos deles. */
export function effectCount(rule: Rule): number {
  return [...rule.do, ...rule.otherwise].reduce(
    (total, s) => total + 1 + (s.effect === 'check' ? s.on_pass.length + s.on_fail.length : 0),
    0,
  );
}

/** O motivo de o alvo atual não valer (o gatilho mudou, por exemplo), ou `''`. */
export function targetProblem(
  effect: Effect,
  actor: boolean,
  campaign: Campaign,
  scope: ActionScope | null = null,
  tester: Tester | null = null,
): string {
  const current = targetValue(effect);
  return (
    targetChoices(effect, actor, campaign, scope, tester).find((c) => c.value === current)
      ?.reason ?? ''
  );
}

// --- sinal de "ganha / perde", "melhora / piora" ---------------------------------------

/** O texto é um número, um dado ou um nome sozinho (não precisa de parênteses para ganhar sinal). */
const PLAIN = /^[A-Za-z0-9_]+$/;

/**
 * A quantia negada inteira, ou `null`: "-5" e "-1d4" dão "5" e "1d4"; "-(FOR + 1)" dá "FOR + 1" quando o parêntese
 * vai até o fim. "-5 + FOR" (FOR menos 5) e "-(a) + (b)" não são negações da conta inteira: dão `null`.
 */
function negated(amount: string): string | null {
  const text = amount.trim();
  if (!text.startsWith('-')) {
    return null;
  }
  const rest = text.slice(1).trim();
  if (PLAIN.test(rest)) {
    return rest;
  }
  if (!rest.startsWith('(') || !rest.endsWith(')')) {
    return null;
  }
  let depth = 0;
  for (let i = 0; i < rest.length; i++) {
    depth += rest[i] === '(' ? 1 : rest[i] === ')' ? -1 : 0;
    if (depth === 0 && i < rest.length - 1) {
      return null; // o primeiro parêntese fecha antes do fim: "(a) + (b)"
    }
  }
  return rest.slice(1, -1).trim();
}

/** O sentido de uma quantia: `-1` se ela é a negação de uma conta inteira ("-5", "-(FOR + 1)"), senão `1`. */
export function signOf(amount: string): 1 | -1 {
  return negated(amount) === null ? 1 : -1;
}

/** A quantia sem o sinal: "-5" vira "5", "-(FOR + 1)" vira "FOR + 1"; o resto fica como está ("-5 + FOR"). */
export function magnitude(amount: string): string {
  return negated(amount) ?? amount.trim();
}

/** A quantia com o sentido dado: "5" e `-1` dão "-5"; "FOR + 1" e `-1` dão "-(FOR + 1)". */
export function withSign(amount: string, sign: 1 | -1): string {
  const text = magnitude(amount);
  if (sign > 0 || text === '') {
    return text;
  }
  return PLAIN.test(text) ? `-${text}` : `-(${text})`;
}

// --- a regra inteira -------------------------------------------------------------------

/**
 * Uma regra nova: quando o grupo muda de local, cada personagem ganha 1 do primeiro recurso (ou sofre 1 de dano, sem
 * recurso). Toda regra precisa de um efeito; este é só o ponto de partida que o autor troca.
 */
export function rule(id: string, name: string, choices: Choices): Rule {
  const effect = newEffect(
    choices.campaign.resources.length > 0 ? 'change_resource' : 'damage',
    choices,
    false,
  );
  return {
    id,
    name,
    description: '',
    on: newTrigger('move'),
    when: [],
    do: [effect],
    otherwise: [],
    cycle_ack: null,
  };
}

/**
 * A regra que reage à mudança de um recurso, a partir de uma recém-criada. O efeito é dano, e não o de sempre: mudar um
 * recurso poderia ser mudar o próprio, e a regra dispararia a si mesma.
 */
export function reactingTo(rule: Rule, resource: string, choices: Choices): Rule {
  const on: Trigger = { event: 'resource_changed', resource, direction: null };
  return { ...rule, on, do: [newEffect('damage', choices, true, on)] };
}

/** Acrescenta uma regra; `reserved` são os ids das regras do sistema, que ela não pode repetir. */
export function addRule(
  campaign: Campaign,
  choices: Omit<Choices, 'campaign'>,
  reserved: readonly string[] = [],
  name = freshName(campaign.rules, 'Nova regra'),
): Campaign {
  const id = freeId(campaign, 'rule', name, undefined, reserved);
  return { ...campaign, rules: [...campaign.rules, rule(id, name, { ...choices, campaign })] };
}
