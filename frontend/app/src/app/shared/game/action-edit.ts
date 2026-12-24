import type { Action, Campaign } from '@contract/api_responses';
import { freeId, freshName } from './campaign-edit';
import {
  newEffect,
  type ActionScope,
  type Choices,
  type Effect,
  type EffectKind,
} from './rule-edit';

/** Um passo de uma ação própria: um efeito, o movimento do grupo ou um teste de habilidade com os dois ramos. */
export type Step = Action['steps'][number];
/** Um passo de dentro de um ramo do teste: tudo, menos outro teste. */
export type Leaf = Exclude<Step, { effect: 'check' }>;
/** O tipo de um passo: os dos efeitos das regras, o movimento do grupo e o teste. */
export type StepKind = EffectKind | 'move' | 'check';

/** Os passos que o botão "+ passo" oferece, no vocabulário das ações. */
export const STEP_KINDS: readonly { kind: StepKind; label: string }[] = [
  { kind: 'check', label: 'Testar uma habilidade' },
  { kind: 'damage', label: 'Dar dano' },
  { kind: 'heal', label: 'Curar' },
  { kind: 'change_resource', label: 'Ganhar ou perder um recurso' },
  { kind: 'set_resource', label: 'Pôr um recurso num valor' },
  { kind: 'change_disposition', label: 'Mudar o humor de um NPC' },
  { kind: 'item', label: 'Dar ou tirar um item' },
  { kind: 'reveal_fact', label: 'Revelar um fato' },
  { kind: 'beat', label: 'Mover um marco' },
  { kind: 'move', label: 'Mover o grupo' },
];

/** O escopo dos efeitos de uma ação (quem usa e o alvo escolhido). */
export function scopeOf(action: Action): ActionScope {
  return { role: action.role, param: action.param };
}

/** O tipo de um passo, como a lista dele o mostra. */
export function stepKind(step: Step): StepKind {
  if (step.effect === 'move' || step.effect === 'check') {
    return step.effect;
  }
  return step.effect === 'give_item' || step.effect === 'take_item'
    ? 'item'
    : step.effect === 'activate_beat' ||
        step.effect === 'complete_beat' ||
        step.effect === 'fail_beat'
      ? 'beat'
      : step.effect;
}

/** O passo padrão de um tipo; o teste leva a primeira habilidade e a primeira dificuldade que existem. */
export function newStep(
  kind: StepKind,
  choices: Choices,
  difficulties: readonly string[],
  action: Action,
  inBranch = false,
): Step {
  if (kind === 'check') {
    return {
      effect: 'check',
      skill: choices.skills[0] ?? '',
      difficulty: difficulties[0] ?? '',
      on_pass: [],
      on_fail: [],
    };
  }
  if (kind === 'move') {
    return {
      effect: 'move',
      to_location_id:
        action.param === 'location' ? null : (choices.campaign.locations[0]?.id ?? null),
    };
  }
  void inBranch;
  return newEffect(kind, choices, action.role === 'action') as Effect as Step;
}

/** Os passos que cabem na ação, contando os de dentro dos ramos (o teto do servidor). */
export function stepCount(action: Action): number {
  return action.steps.reduce(
    (total, s) => total + 1 + (s.effect === 'check' ? s.on_pass.length + s.on_fail.length : 0),
    0,
  );
}

export const MAX_STEPS = 16;

/** Uma ação nova: de quem a usa, sem alvo, com um passo que o autor troca (perder um recurso, ou dano sem recurso). */
export function action(id: string, name: string, choices: Choices): Action {
  const first = newEffect(
    choices.campaign.resources.length > 0 ? 'change_resource' : 'damage',
    choices,
    true,
  );
  return {
    id,
    name,
    description: '',
    role: 'action',
    llm: false,
    param: null,
    steps: [first as Step],
  };
}

/** Acrescenta uma ação; `reserved` são os ids das ações do sistema, que ela não pode repetir. */
export function addAction(
  campaign: Campaign,
  choices: Omit<Choices, 'campaign'>,
  reserved: readonly string[] = [],
  name = freshName(campaign.actions, 'Nova ação'),
): Campaign {
  const id = freeId(campaign, 'action', name, undefined, reserved);
  return {
    ...campaign,
    actions: [...campaign.actions, action(id, name, { ...choices, campaign })],
  };
}
