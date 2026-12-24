import type { Step } from '@shared/game/action-edit';
import { newStep, STEP_KINDS } from '@shared/game/action-edit';
import type { Action } from '@contract/api_responses';
import { GROUP_MODES, groupOf } from '@shared/game/condition-tree';
import type { RuleCondition } from '@shared/game/references';
import {
  conditionChoices,
  CONDITIONS,
  effectChoices,
  EFFECTS,
  fromLine,
  newCondition,
  newEffect,
  targetChoices,
  targetValue,
  TRIGGERS,
  type ActionScope,
  type Choices,
  type ConditionKind,
  type Effect,
  type EffectKind,
  type SimpleCondition,
  type Trigger,
} from '@shared/game/rule-edit';
import { SYSTEM } from './campaign';

/** O que cabe numa linha nova: uma condição, um efeito, um passo de ação ou um passo de dentro de um teste. */
export type Accepts = 'condition' | 'effect' | 'step' | 'leaf';

/** Uma linha que o roteiro pode ganhar. */
export type Piece = RuleCondition | Effect | Step;

/** Uma sugestão: a linha como ela vai ficar e, se não cabe ali, o motivo. */
export interface Suggestion {
  label: string;
  reason: string;
  piece: Piece | null;
}

/** De onde a linha nova tira o que pode citar. */
export interface Context {
  accepts: Accepts;
  choices: Choices;
  actor: boolean;
  trigger?: Trigger;
  action?: Action;
  scope: ActionScope | null;
  /** O marco dono das condições: ele não pode citar a si mesmo. */
  ownBeatId?: string;
}

const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** "dano 1d4" são as palavras "dano" e a quantia "1d4": o número do fim já entra na linha. */
function read(query: string): { words: string[]; amount: string } {
  const found = /(?:^|\s)(\d*d\d+|\d+)\s*$/.exec(query);
  const text = found ? query.slice(0, found.index) : query;
  return { words: plain(text).split(/\s+/).filter(Boolean), amount: found?.[1] ?? '' };
}

function conditions(ctx: Context, amount: string): Suggestion[] {
  const { choices, actor } = ctx;
  const c = choices.campaign;
  const of = (kind: ConditionKind, patch: Partial<SimpleCondition>): RuleCondition => {
    const line = newCondition(kind, choices, actor, ctx.ownBeatId);
    return fromLine({ ...line, condition: { ...line.condition, ...patch } as SimpleCondition });
  };
  const whole = /^\d+$/.test(amount) ? Number(amount) : null;
  const row = (label: string, piece: Piece): Suggestion => ({ label, piece, reason: '' });
  return [
    ...c.locations.map((l) =>
      row(`o grupo estiver em ${l.name}`, of('at_location', { location_id: l.id })),
    ),
    ...c.npcs.map((n) => row(`${n.name} estiver caído`, of('npc_down', { npc_id: n.id }))),
    ...c.beats
      .filter((b) => b.id !== ctx.ownBeatId)
      .map((b) =>
        row(`o marco «${b.title}» estiver concluído`, of('beat_done', { beat_id: b.id })),
      ),
    ...c.resources
      .filter((r) => choices.publicResources.includes(r.id))
      .map((r) =>
        row(
          `${actor ? 'essa pessoa' : 'algum personagem'} tiver ${r.name} de pelo menos ${whole ?? 1}`,
          of('resource', { resource: r.id, value: whole ?? 1 }),
        ),
      ),
    ...SYSTEM.skills.map((s) =>
      row(
        `algum personagem tiver passado num teste de ${s.name}`,
        of('check_passed', { skill_id: s.id }),
      ),
    ),
    row(`o turno for pelo menos o ${whole ?? 1}`, of('turn_at_least', { turn: whole ?? 1 })),
    ...GROUP_MODES.map((m) =>
      row(`grupo: ${m.label}`, groupOf(m.mode, [of('turn_at_least', { turn: whole ?? 1 })])),
    ),
  ];
}

function effects(ctx: Context, amount: string): Suggestion[] {
  const { choices, actor, trigger, scope } = ctx;
  const c = choices.campaign;
  const n = amount || '1';
  const of = (kind: EffectKind, patch: object = {}): Effect =>
    ({ ...newEffect(kind, choices, actor, trigger), ...patch }) as Effect;
  const who = (effect: Effect): string =>
    targetChoices(effect, actor, c, scope).find((t) => t.value === targetValue(effect))?.label ??
    '';
  const row = (piece: Effect, rest: string): Suggestion => ({
    label: `${who(piece)} ${rest}`.trim(),
    piece,
    reason: '',
  });
  return [
    row(of('damage', { amount: n }), `sofre ${n} de dano`),
    row(of('heal', { amount: n }), `recupera ${n} de vida`),
    ...c.resources.flatMap((r) => [
      row(of('change_resource', { resource: r.id, by: n }), `ganha ${n} de ${r.name}`),
      row(of('change_resource', { resource: r.id, by: `-${n}` }), `perde ${n} de ${r.name}`),
    ]),
    ...c.facts.map((f) => row(of('reveal_fact', { fact_id: f.id }), `revela o fato «${f.text}»`)),
    ...c.beats.flatMap((b) => [
      row(of('beat', { effect: 'activate_beat', beat_id: b.id }), `o marco «${b.title}» começa`),
      row(
        of('beat', { effect: 'complete_beat', beat_id: b.id }),
        `o marco «${b.title}» é concluído`,
      ),
    ]),
  ];
}

function steps(ctx: Context): Suggestion[] {
  const { choices, action } = ctx;
  const blank =
    action &&
    newStep(
      'check',
      choices,
      SYSTEM.difficulties.map((d) => d.id),
      action,
    );
  return [
    ...(blank && ctx.accepts === 'step'
      ? SYSTEM.skills.map((s) => ({
          label: `testa ${s.name}, com “se passar” e “se falhar”`,
          piece: { ...blank, skill: s.id } as Step,
          reason: '',
        }))
      : []),
    ...choices.campaign.locations.map((l) => ({
      label: `o grupo vai para ${l.name}`,
      piece: { effect: 'move', to_location_id: l.id } as Step,
      reason: '',
    })),
  ];
}

/** Os tipos de linha, para quem ainda não digitou nada: o vocabulário inteiro do lugar. */
function kinds(ctx: Context): Suggestion[] {
  const { choices, actor, trigger, action } = ctx;
  if (ctx.accepts === 'condition') {
    return [
      ...conditionChoices(choices, ctx.ownBeatId).map((c) => ({
        label: c.label,
        reason: c.reason,
        piece: c.reason ? null : fromLine(newCondition(c.kind, choices, actor, ctx.ownBeatId)),
      })),
      {
        label: 'Um grupo: ao menos uma destas',
        reason: '',
        piece: groupOf('any', [fromLine(newCondition('turn_at_least', choices, actor))]),
      },
    ];
  }
  if (ctx.accepts === 'effect' || action === undefined) {
    return effectChoices(choices).map((e) => ({
      label: e.label,
      reason: e.reason,
      piece: e.reason ? null : newEffect(e.kind, choices, actor, trigger),
    }));
  }
  return STEP_KINDS.filter((s) => ctx.accepts === 'step' || s.kind !== 'check').map((s) => ({
    label: s.label,
    reason: '',
    piece: newStep(
      s.kind,
      choices,
      SYSTEM.difficulties.map((d) => d.id),
      action,
    ),
  }));
}

/** O que existe mas mora noutro lugar: aparece com o motivo, em vez de a busca parecer vazia. */
function elsewhere({ accepts, trigger }: Context): Suggestion[] {
  const no = (list: readonly { label: string }[], reason: string): Suggestion[] =>
    list.map((one) => ({ label: one.label, reason, piece: null }));
  if (accepts === 'step' || accepts === 'leaf') {
    return no(CONDITIONS, 'É uma condição: numa ação, use um teste');
  }
  if (trigger === undefined) {
    return no([...EFFECTS, ...TRIGGERS], 'Só vale numa regra: crie uma na Lógica');
  }
  return [
    ...(accepts === 'condition'
      ? no(EFFECTS, 'É um efeito: vai no “então”')
      : no(CONDITIONS, 'É uma condição: vai no “se”')),
    ...no(TRIGGERS, 'É um evento: troque na linha 1'),
  ];
}

/** As sugestões para o que a pessoa digitou, com as que cabem primeiro. Vazio mostra todos os tipos de linha. */
export function suggest(ctx: Context, query: string): Suggestion[] {
  const { words, amount } = read(query);
  if (words.length === 0) {
    return kinds(ctx);
  }
  const match = (s: Suggestion): boolean => {
    const label = plain(s.label);
    return words.every((word) => label.includes(word));
  };
  const exact =
    ctx.accepts === 'condition'
      ? conditions(ctx, amount)
      : [...effects(ctx, amount), ...(ctx.accepts === 'effect' ? [] : steps(ctx))];
  return [
    ...[...exact, ...kinds(ctx)].filter(match).slice(0, 7),
    ...elsewhere(ctx).filter(match).slice(0, 2),
  ];
}
