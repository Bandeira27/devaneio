import type { Action, Beat, Campaign, Rule } from '@contract/api_responses';
import type { Effect, RuleStep } from './rule-edit';

/**
 * Quem cita quem numa campanha: trocar o id de um item em condições, regras e fórmulas, e achar onde um recurso é
 * usado. As funções são puras e devolvem cópias; `campaign-edit.ts` as usa ao renomear um item.
 */

/** Os tipos de item que têm id e são citados por outros. */
export type ItemKind =
  | 'location'
  | 'npc'
  | 'faction'
  | 'beat'
  | 'fact'
  | 'lore'
  | 'resource'
  | 'rule'
  | 'action'
  | 'sheet';

/** Uma condição de um marco ou de um fato (todas as de uma lista precisam valer). */
export type Condition = Beat['activate_when'][number];

/** Uma condição de regra: as mesmas de marcos e fatos, podendo olhar quem o evento afetou (`actor`). */
export type RuleCondition = Rule['when'][number];

type AnyCondition = Condition | RuleCondition;

/** Um id que muda: de que tipo, de qual para qual. */
export interface Rename {
  kind: ItemKind;
  from: string;
  to: string;
}

const swap = (r: Rename, kind: ItemKind, id: string): string =>
  r.kind === kind && id === r.from ? r.to : id;
const swapNullable = (r: Rename, kind: ItemKind, id: string | null): string | null =>
  id === null ? null : swap(r, kind, id);

/** Um nome numa fórmula: começa por letra ou `_` e não vem colado a outro nome nem a um número (o `d6` de `2d6`). */
const NAME = /(?<![A-Za-z0-9_])[A-Za-z_][A-Za-z0-9_]*/g;

/**
 * A fórmula com um nome trocado por outro, palavra inteira (`ESTRESSE` vira `TENSAO`, `ESTRESSE_MAX` fica). Só
 * atributos e recursos se escrevem em maiúsculas; funções e dados (`max`, `1d4`) são minúsculos e nunca casam.
 */
export function renameInFormula(text: string, from: string, to: string): string {
  return text.replace(NAME, (name) => (name === from ? to : name));
}

/** A condição com o id trocado onde ela o cita, em qualquer nível de `any`, `all` e `not`. */
export function renameInCondition<C extends AnyCondition>(condition: C, r: Rename): C {
  return renamed(condition, r) as C;
}

function renamed(c: AnyCondition, r: Rename): AnyCondition {
  switch (c.kind) {
    case 'at_location':
      return { ...c, location_id: swap(r, 'location', c.location_id) };
    case 'check_passed':
      return { ...c, location_id: swapNullable(r, 'location', c.location_id) };
    case 'npc_down':
    case 'npc_hostile':
      return { ...c, npc_id: swap(r, 'npc', c.npc_id) };
    case 'beat_active':
    case 'beat_done':
    case 'beat_failed':
      return { ...c, beat_id: swap(r, 'beat', c.beat_id) };
    case 'resource_at_least':
    case 'resource_at_most':
      return {
        ...c,
        npc_id: swapNullable(r, 'npc', c.npc_id),
        resource: swap(r, 'resource', c.resource),
      };
    case 'fact_revealed':
      return { ...c, fact_id: swap(r, 'fact', c.fact_id) };
    case 'turn_at_least':
    case 'carries_item':
    case 'attribute_at_least':
    case 'attribute_at_most':
      return c;
    case 'any':
    case 'all':
      return { ...c, of: c.of.map((inner) => renamed(inner, r)) } as AnyCondition;
    case 'not':
      return { ...c, condition: renamed(c.condition, r) } as AnyCondition;
  }
}

/** A regra com o id trocado no gatilho, nas condições, nos efeitos e, se for um recurso, nas fórmulas dos efeitos. */
export function renameInRule(rule: Rule, r: Rename): Rule {
  return {
    ...rule,
    on: renamedTrigger(rule.on, r),
    when: rule.when.map((c) => renameInCondition(c, r)),
    do: rule.do.map((e) => renamedStep(e, r)) as Rule['do'],
    otherwise: rule.otherwise.map((e) => renamedStep(e, r)),
  };
}

/** Um passo de regra com o id trocado: num teste, nos efeitos dos dois ramos (a habilidade é do sistema). */
function renamedStep(step: RuleStep, r: Rename): RuleStep {
  if (step.effect !== 'check') {
    return renamedEffect(step, r);
  }
  const inside = (effects: readonly Effect[]): Effect[] => effects.map((e) => renamedEffect(e, r));
  return { ...step, on_pass: inside(step.on_pass), on_fail: inside(step.on_fail) };
}

/** A ação com o id trocado nos passos: lugar, NPC, recurso, marco e fato, e as fórmulas se for um recurso. */
export function renameInAction(action: Action, r: Rename): Action {
  const step = <S extends Action['steps'][number]>(s: S): S => {
    if (s.effect === 'move') {
      return { ...s, to_location_id: swapNullable(r, 'location', s.to_location_id) };
    }
    if (s.effect === 'check') {
      return {
        ...s,
        on_pass: s.on_pass.map(step),
        on_fail: s.on_fail.map(step),
      } as S;
    }
    return renamedEffect(s, r) as S;
  };
  return { ...action, steps: action.steps.map(step) as Action['steps'] };
}

function renamedTrigger(on: Rule['on'], r: Rename): Rule['on'] {
  switch (on.event) {
    case 'move':
      return {
        ...on,
        to_location_id: swapNullable(r, 'location', on.to_location_id),
        from_location_id: swapNullable(r, 'location', on.from_location_id),
      };
    case 'resource_changed':
      return { ...on, resource: swapNullable(r, 'resource', on.resource) };
    case 'beat_activated':
    case 'beat_done':
    case 'beat_failed':
      return { ...on, beat_id: swapNullable(r, 'beat', on.beat_id) };
    case 'reveal':
      return { ...on, fact_id: swapNullable(r, 'fact', on.fact_id) };
    case 'talk': // o tópico é do NPC, e só o id do NPC se renomeia daqui
      return { ...on, npc_id: swapNullable(r, 'npc', on.npc_id) };
    case 'check': // a habilidade é do sistema, não da campanha
    case 'damage':
    case 'heal':
    case 'turn_end':
    case 'item_gained': // o item é do sistema
    case 'item_lost':
      return on;
  }
}

function renamedEffect(e: Effect, r: Rename): Effect {
  const formula = (text: string): string =>
    r.kind === 'resource' ? renameInFormula(text, r.from, r.to) : text;
  switch (e.effect) {
    case 'change_resource':
      return {
        ...e,
        npc_id: swapNullable(r, 'npc', e.npc_id),
        resource: swap(r, 'resource', e.resource),
        by: formula(e.by),
      };
    case 'set_resource':
      return {
        ...e,
        npc_id: swapNullable(r, 'npc', e.npc_id),
        resource: swap(r, 'resource', e.resource),
        to: formula(e.to),
      };
    case 'damage':
    case 'heal':
      return { ...e, npc_id: swapNullable(r, 'npc', e.npc_id), amount: formula(e.amount) };
    case 'change_disposition':
      return { ...e, npc_id: swapNullable(r, 'npc', e.npc_id), by: formula(e.by) };
    case 'give_item':
    case 'take_item':
      return { ...e, npc_id: swapNullable(r, 'npc', e.npc_id) };
    case 'reveal_fact':
      return { ...e, fact_id: swap(r, 'fact', e.fact_id) };
    case 'activate_beat':
    case 'complete_beat':
    case 'fail_beat':
      return { ...e, beat_id: swap(r, 'beat', e.beat_id) };
  }
}

/** As fórmulas de um efeito (o quanto muda, o valor novo, o dano ou a cura). */
function formulasOf(e: Effect): string[] {
  switch (e.effect) {
    case 'change_resource':
    case 'change_disposition':
      return [e.by];
    case 'set_resource':
      return [e.to];
    case 'damage':
    case 'heal':
      return [e.amount];
    default:
      return [];
  }
}

/**
 * Onde um recurso é usado: o tipo do lugar, o nome que o autor reconhece e se o lugar **expõe** o valor. Expõe quem
 * o lê para algo que todos veem (gatilho, condição, fórmula, condição de marco ou fato): esconder o recurso dá erro
 * ali. O alvo de um efeito (`change_resource` de `ESTRESSE` com `by: '1'`) e o valor inicial de um NPC citam sem
 * expor, como o servidor entende.
 */
export interface Usage {
  where: 'regra' | 'acao' | 'marco' | 'fato' | 'npc';
  name: string;
  exposes: boolean;
  /** A posição na lista do tipo (a regra 0 é a primeira), para a tela levar até ela. */
  index: number;
}

/**
 * Os lugares da campanha que citam um recurso: regras (gatilho, condição, efeito ou fórmula), ações (passo ou fórmula), condições de marcos e
 * de fatos, e NPCs com valor inicial dele. "Cita" quer dizer que renomear o recurso mudaria aquele lugar: assim a
 * resposta usa o mesmo percurso do renomear e não pode discordar dele.
 */
export function resourceUsage(campaign: Campaign, id: string): Usage[] {
  const probe: Rename = { kind: 'resource', from: id, to: '\u0000' };
  const changes = <T>(value: T, rename: (v: T, r: Rename) => T): boolean =>
    JSON.stringify(rename(value, probe)) !== JSON.stringify(value);
  const cites = (list: AnyCondition[]): boolean => list.some((c) => changes(c, renameInCondition));
  const inFormula = (effects: readonly Effect[]): boolean =>
    effects.some((e) => formulasOf(e).some((f) => renameInFormula(f, id, probe.to) !== f));
  const exposes = (rule: Rule): boolean =>
    changes(rule.on, renamedTrigger) || cites(rule.when) || inFormula(effectsOfRule(rule));
  return [
    ...campaign.rules.flatMap((rule, index): Usage[] =>
      changes(rule, renameInRule)
        ? [{ where: 'regra', name: rule.name || rule.id, exposes: exposes(rule), index }]
        : [],
    ),
    ...campaign.actions.flatMap((action, index): Usage[] =>
      changes(action, renameInAction)
        ? [
            {
              where: 'acao',
              name: action.name || action.id,
              exposes: inFormula(effectsOf(action)),
              index,
            },
          ]
        : [],
    ),
    ...campaign.beats.flatMap((b, index): Usage[] =>
      cites([...b.activate_when, ...b.complete_when])
        ? [{ where: 'marco', name: b.title || b.id, exposes: true, index }]
        : [],
    ),
    ...campaign.facts.flatMap((f, index): Usage[] =>
      cites(f.reveal_when) ? [{ where: 'fato', name: f.text || f.id, exposes: true, index }] : [],
    ),
    ...campaign.npcs.flatMap((n, index): Usage[] => {
      const name = n.name || n.id;
      // A condição de um tópico decide o que o jogador vê para conversar: expõe o valor, como a de um marco.
      if ((n.talk?.topics ?? []).some((t) => cites(t.when))) {
        return [{ where: 'npc', name, exposes: true, index }];
      }
      return Object.hasOwn(n.resources, id) ? [{ where: 'npc', name, exposes: false, index }] : [];
    }),
  ];
}

/** Os efeitos de uma regra: os do "então" e os do "senão", inclusive os de dentro dos testes. */
function effectsOfRule(rule: Rule): Effect[] {
  return [...rule.do, ...rule.otherwise].flatMap((step): Effect[] =>
    step.effect === 'check' ? [...step.on_pass, ...step.on_fail] : [step],
  );
}

/** Os efeitos de uma ação, inclusive os de dentro dos testes. */
function effectsOf(action: Action): Effect[] {
  return action.steps.flatMap((step): Effect[] => {
    const steps = step.effect === 'check' ? [...step.on_pass, ...step.on_fail] : [step];
    return steps.filter((s): s is Effect & typeof s => s.effect !== 'move');
  });
}

/** O lugar que cita o recurso também o muda (uma regra ou ação com um efeito sobre ele)? */
export function changesResource(campaign: Campaign, use: Usage, id: string): boolean {
  const action = campaign.actions[use.index];
  const rule = campaign.rules[use.index];
  const effects =
    use.where === 'regra'
      ? rule
        ? effectsOfRule(rule)
        : []
      : use.where === 'acao' && action
        ? effectsOf(action)
        : [];
  return effects.some((e) => 'resource' in e && e.resource === id);
}
