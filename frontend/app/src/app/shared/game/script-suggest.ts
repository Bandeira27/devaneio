import { plain } from './plain';
import type { Action } from '@contract/api_responses';
import { MAX_STEPS, STEP_KINDS, newStep, scopeOf, stepCount, type Step } from './action-edit';
import { GROUP_MODES, groupOf, type GroupMode } from './condition-tree';
import type { Own } from './campaign-edit';
import type { RuleCondition } from './references';
import {
  CONDITIONS,
  EFFECTS,
  TRIGGERS,
  conditionChoices,
  effectChoices,
  fromLine,
  fromMeasure,
  newCheck,
  newCondition,
  newEffect,
  ofWho,
  targetChoices,
  testerChoices,
  withTarget,
  type Choices,
  type ConditionKind,
  type Effect,
  type EffectKind,
  type Tester,
  type SimpleCondition,
  type Trigger,
} from './rule-edit';
import type { Accepts, Piece } from './script';

/**
 * O que a linha em branco do roteiro sugere para o que se digitou: linhas prontas, escritas como vão aparecer, e o que
 * existe mas não cabe ali, com o motivo. Funções puras; só oferece o que o servidor aceitaria.
 */

/** Uma sugestão: a linha como ela vai ficar e, se não cabe ali, o motivo (e então `piece` é `null`). */
export interface Suggestion {
  label: string;
  reason: string;
  piece: Piece | null;
}

/** Um nome que a linha pode citar e que não vem da campanha (ou vem dela e do sistema juntos). */
interface Named {
  value: string;
  label: string;
}

/** Onde a linha nova vai entrar e o que ela pode citar. */
export interface SuggestContext {
  accepts: Accepts;
  /** Cabe um grupo aqui? */
  groups: boolean;
  choices: Choices;
  words: {
    skills: readonly Named[];
    items: readonly Named[];
    /** O que um personagem pode carregar: os itens do sistema e os do kit inicial. */
    carried: readonly Named[];
    attributes: readonly Named[];
    /** Todos os recursos, do sistema e da campanha, inclusive os escondidos. */
    resources: readonly Named[];
  };
  difficulties: readonly string[];
  /** Vale "essa pessoa" (ou "quem usa", numa ação, ou "quem testou", no ramo de um teste)? */
  actor: boolean;
  /** O evento da regra; sem ele nem `action`, as condições são de um marco, fato ou assunto. */
  trigger?: Trigger;
  action?: Action;
  /** No ramo de um teste de regra, quem ele manda testar. */
  tester?: Tester | null;
  /** Quantos efeitos a regra já tem (o servidor aceita até `MAX_EFFECTS`). */
  effects?: number;
  /** O marco ou o fato dono das condições: ele não pode citar a si mesmo. */
  own?: Own;
}

/** O teto de efeitos de uma regra, o mesmo do servidor. */
export const MAX_EFFECTS = 16;
/** Por que uma ação do anfitrião não testa habilidade. */
const NO_TESTER = 'A ação do anfitrião não tem quem faça o teste';

const CHECK = 'Testar uma habilidade';
const NO_SKILLS = 'O sistema não tem habilidades';
const NO_NESTING = 'Um teste não cabe dentro de outro';

/** Quantas linhas que cabem e quantas que não cabem a lista mostra, no máximo. */
const FITTING = 7;
const MISFITS = 2;

/** "dano 1d4" são as palavras "dano" e a quantia "1d4": o número do fim já entra na linha. */
function read(query: string): { words: string[]; amount: string } {
  const found = /(?:^|\s)(\d*d\d+|\d+)\s*$/.exec(query);
  const text = found ? query.slice(0, found.index) : query;
  return { words: plain(text).split(/\s+/).filter(Boolean), amount: found?.[1] ?? '' };
}

const fits = (label: string, piece: Piece): Suggestion => ({ label, reason: '', piece });

/** O nome de um item, ou o que as lacunas dizem de um sem nome. */
const nameOf = (text: string): string => text.trim() || '(sem nome)';

/** As condições prontas: primeiro as afirmadas, depois as negadas. */
function conditions(ctx: SuggestContext, amount: string): Suggestion[] {
  const { choices, actor } = ctx;
  const c = choices.campaign;
  const number = /^\d+$/.test(amount) ? Number(amount) : null;
  /** A frase de algo que se pergunta de alguém: "essa pessoa" se o gatilho afeta alguém, senão algum personagem. */
  const ofSomeone = (rest: string) => ({
    yes: `${actor ? 'essa pessoa' : 'algum personagem'} ${rest}`,
    no: actor ? `essa pessoa não ${rest}` : `nenhum personagem ${rest}`,
  });
  const beats = c.beats.filter((b) => b.id !== ctx.own?.beat);
  const rows: {
    yes: string;
    no: string;
    kind: ConditionKind;
    /** O que muda na condição padrão do tipo... */
    patch?: object;
    /** ...ou a condição inteira, já pronta. */
    condition?: SimpleCondition;
  }[] = [
    ...c.locations.map((l) => ({
      yes: `o grupo estiver em ${nameOf(l.name)}`,
      no: `o grupo não estiver em ${nameOf(l.name)}`,
      kind: 'at_location' as const,
      patch: { location_id: l.id },
    })),
    ...c.npcs.map((n) => ({
      yes: `${nameOf(n.name)} estiver caído`,
      no: `${nameOf(n.name)} não estiver caído`,
      kind: 'npc_down' as const,
      patch: { npc_id: n.id },
    })),
    ...c.npcs.map((n) => ({
      yes: `${nameOf(n.name)} estiver hostil`,
      no: `${nameOf(n.name)} não estiver hostil`,
      kind: 'npc_hostile' as const,
      patch: { npc_id: n.id },
    })),
    ...(
      [
        ['beat_done', 'estiver concluído'],
        ['beat_active', 'estiver em andamento'],
        ['beat_failed', 'tiver falhado'],
      ] as const
    ).flatMap(([kind, point]) =>
      beats.map((b) => ({
        yes: `o marco «${nameOf(b.title)}» ${point}`,
        no: `o marco «${nameOf(b.title)}» não ${point}`,
        kind,
        patch: { beat_id: b.id },
      })),
    ),
    ...c.facts
      .filter((f) => f.id !== ctx.own?.fact)
      .map((f) => ({
        yes: `o fato «${nameOf(f.text)}» já tiver sido revelado`,
        no: `o fato «${nameOf(f.text)}» ainda não tiver sido revelado`,
        kind: 'fact_revealed' as const,
        patch: { fact_id: f.id },
      })),
    ...ctx.words.carried.map((item) => ({
      ...ofSomeone(`carregar ${item.label}`),
      kind: 'carries_item' as const,
      patch: { item: item.value },
    })),
    ...[
      ...ctx.words.resources.filter((r) => choices.publicResources.includes(r.value)),
      ...ctx.words.attributes,
    ].flatMap((stat) =>
      [false, true].map((most) => ({
        ...ofSomeone(`tiver ${stat.label} de ${most ? 'no máximo' : 'pelo menos'} ${number ?? 1}`),
        kind: 'resource' as const,
        condition: fromMeasure({
          who: actor ? 'actor' : 'any_character',
          npc_id: null,
          stat: stat.value,
          attribute: choices.attributes.includes(stat.value),
          most,
          value: number ?? 1,
        }),
      })),
    ),
    ...ctx.words.skills.map((s) => ({
      yes: `algum personagem tiver passado num teste de ${s.label}`,
      no: `nenhum personagem tiver passado num teste de ${s.label}`,
      kind: 'check_passed' as const,
      patch: { skill_id: s.value },
    })),
    {
      yes: `o turno for pelo menos o ${number ?? 1}`,
      no: `o turno for antes do ${number ?? 1}`,
      kind: 'turn_at_least',
      patch: { turn: number ?? 1 },
    },
  ];
  const piece = (row: (typeof rows)[number], negated: boolean): RuleCondition => {
    const base = row.condition ?? newCondition(row.kind, choices, actor, ctx.own).condition;
    return fromLine({ condition: { ...base, ...row.patch } as SimpleCondition, negated });
  };
  return [
    ...rows.map((row) => fits(row.yes, piece(row, false))),
    ...rows.map((row) => fits(row.no, piece(row, true))),
  ];
}

/** Os efeitos prontos, com cada alvo que vale: o de sempre primeiro. */
function effects(ctx: SuggestContext, amount: string): Suggestion[] {
  const { choices, actor, trigger, action } = ctx;
  const c = choices.campaign;
  const n = amount || '1';
  const scope = action ? scopeOf(action) : null;
  const make = (kind: EffectKind, patch: object = {}): Effect =>
    ({ ...newEffect(kind, choices, actor, trigger), ...patch }) as Effect;
  /** Uma linha por alvo que vale; `say` escreve a frase com o nome dele. */
  const each = (effect: Effect, say: (who: string) => string): Suggestion[] =>
    targetChoices(effect, actor, c, scope, ctx.tester)
      .filter((t) => t.reason === '')
      .map((t) => fits(say(t.label), withTarget(effect, t.value) as Piece));
  const rows: Suggestion[][] = [
    each(make('damage', { amount: n }), (who) => `${who} sofre ${n} de dano`),
    each(make('heal', { amount: n }), (who) => `${who} recupera ${n} de vida`),
    // Uma linha só: as habilidades são muitas, e escrever "cada personagem" deve achar também os efeitos.
    action === undefined && ctx.accepts === 'effect' ? checks(ctx) : [],
    ...ctx.words.resources.flatMap((r) => [
      each(
        make('change_resource', { resource: r.value, by: n }),
        (who) => `${who} ganha ${n} de ${r.label}`,
      ),
      each(
        make('change_resource', { resource: r.value, by: `-${n}` }),
        (who) => `${who} perde ${n} de ${r.label}`,
      ),
      each(
        make('set_resource', { resource: r.value, to: n }),
        (who) => `o recurso ${r.label} ${ofWho(who)} passa a ${n}`,
      ),
    ]),
    each(
      make('change_disposition', { by: n }),
      (who) => `o humor ${ofWho(who)} com o grupo melhora em ${n}`,
    ),
    each(
      make('change_disposition', { by: `-${n}` }),
      (who) => `o humor ${ofWho(who)} com o grupo piora em ${n}`,
    ),
    ...ctx.words.items.flatMap((item) => [
      each(
        make('item', { effect: 'give_item', item: item.value }),
        (who) => `${who} recebe ${item.label}`,
      ),
      each(
        make('item', { effect: 'take_item', item: item.value }),
        (who) => `${who} perde ${item.label}`,
      ),
    ]),
    c.facts.map((f) =>
      fits(
        `o fato «${nameOf(f.text)}» é revelado`,
        make('reveal_fact', { fact_id: f.id }) as Piece,
      ),
    ),
    c.beats.flatMap((b) =>
      (
        [
          ['activate_beat', 'começa'],
          ['complete_beat', 'é concluído'],
          ['fail_beat', 'falha'],
        ] as const
      ).map(([effect, verb]) =>
        fits(
          `o marco «${nameOf(b.title)}» ${verb}`,
          make('beat', { effect, beat_id: b.id }) as Piece,
        ),
      ),
    ),
  ];
  // Uma volta por linha: o alvo de sempre de todos os efeitos vem antes do segundo alvo de qualquer um.
  const longest = Math.max(0, ...rows.map((row) => row.length));
  return Array.from({ length: longest }, (_, i) =>
    rows.flatMap((row) => row.slice(i, i + 1)),
  ).flat();
}

/** Os testes que uma regra pode pedir: cada habilidade, por quem o evento afetou e por cada personagem. */
function checks(ctx: SuggestContext): Suggestion[] {
  return testerChoices(ctx.actor)
    .filter((who) => who.reason === '')
    .flatMap((who) =>
      ctx.words.skills.map((s) =>
        fits(
          `${who.label} testa ${s.label}, com “se passar” e “se falhar”`,
          newCheck(who.value as Tester, s.value, ctx.difficulties),
        ),
      ),
    );
}

/** O teste entre os tipos de linha de uma regra. */
function checkKind({ choices, actor, difficulties }: SuggestContext): Suggestion {
  const skill = choices.skills[0];
  return skill === undefined
    ? { label: CHECK, reason: NO_SKILLS, piece: null }
    : fits(CHECK, newCheck(actor ? 'actor' : 'each_character', skill, difficulties));
}

/** Os passos que só uma ação tem: o teste (fora de outro teste) e o movimento do grupo. */
function steps(ctx: SuggestContext, action: Action): Suggestion[] {
  const { choices } = ctx;
  const blank = newStep('check', choices, ctx.difficulties, action);
  return [
    ...(ctx.accepts === 'step'
      ? ctx.words.skills.map((s) => ({
          label: `testa ${s.label}, com “se passar” e “se falhar”`,
          reason: action.role === 'host' ? NO_TESTER : '',
          piece: action.role === 'host' ? null : ({ ...blank, skill: s.value } as Step),
        }))
      : []),
    ...(action.param === 'location'
      ? [
          fits('o grupo vai para o local escolhido', {
            effect: 'move',
            to_location_id: null,
          } as Step),
        ]
      : []),
    ...choices.campaign.locations.map((l) =>
      fits(`o grupo vai para ${nameOf(l.name)}`, {
        effect: 'move',
        to_location_id: l.id,
      } as Step),
    ),
  ];
}

/** Um grupo novo nasce com uma condição (o servidor recusa grupo vazio): a primeira que dá para montar. */
function newGroup(ctx: SuggestContext, mode: GroupMode): RuleCondition {
  const kind =
    conditionChoices(ctx.choices, ctx.own).find((c) => c.reason === '')?.kind ?? 'turn_at_least';
  return groupOf(mode, [fromLine(newCondition(kind, ctx.choices, ctx.actor, ctx.own))]);
}

/** Os tipos de linha, para quem ainda não digitou nada: o vocabulário inteiro do lugar. */
function kinds(ctx: SuggestContext): Suggestion[] {
  const { choices, actor, trigger, action } = ctx;
  if (ctx.accepts === 'condition') {
    return [
      ...conditionChoices(choices, ctx.own).map((c) => ({
        label: c.label,
        reason: c.reason,
        piece: c.reason ? null : fromLine(newCondition(c.kind, choices, actor, ctx.own)),
      })),
      ...GROUP_MODES.map((m) => ({
        label: `Um grupo: ${m.label}`,
        reason: ctx.groups ? '' : 'A tela só monta dois níveis de grupo',
        piece: ctx.groups ? newGroup(ctx, m.mode) : null,
      })),
    ];
  }
  const reasons = new Map<string, string>(effectChoices(choices).map((e) => [e.kind, e.reason]));
  if (action === undefined) {
    return [
      ...(ctx.accepts === 'effect' ? [checkKind(ctx)] : []),
      ...EFFECTS.map((e) => {
        const reason = reasons.get(e.kind) ?? '';
        return {
          label: e.label,
          reason,
          piece: reason ? null : (newEffect(e.kind, choices, actor, trigger) as Piece),
        };
      }),
    ];
  }
  return STEP_KINDS.filter((s) => ctx.accepts === 'step' || s.kind !== 'check').map((s) => {
    const reason =
      s.kind !== 'check'
        ? (reasons.get(s.kind) ?? '')
        : action.role === 'host'
          ? NO_TESTER
          : choices.skills.length === 0
            ? NO_SKILLS
            : '';
    return {
      label: s.label,
      reason,
      piece: reason ? null : newStep(s.kind, choices, ctx.difficulties, action),
    };
  });
}

/** O que existe mas mora noutro lugar: aparece com o motivo, em vez de a busca parecer vazia. */
function elsewhere({ accepts, trigger, action }: SuggestContext): Suggestion[] {
  const no = (list: readonly { label: string }[], reason: string): Suggestion[] =>
    list.map((one) => ({ label: one.label, reason, piece: null }));
  if (action !== undefined) {
    return no(CONDITIONS, 'É uma condição: numa ação, use um teste');
  }
  if (trigger === undefined) {
    return no([...EFFECTS, ...TRIGGERS], 'Só vale numa regra: crie uma na Lógica');
  }
  return [
    ...(accepts === 'branch' ? no([{ label: CHECK }], NO_NESTING) : []),
    ...(accepts === 'condition'
      ? no(EFFECTS, 'É um efeito: vai no “então”')
      : no(CONDITIONS, 'É uma condição: vai no “se”')),
    ...no(TRIGGERS, 'É um evento: troque na linha 1'),
  ];
}

/** As sugestões para o que a pessoa digitou, com as que cabem primeiro. Vazio mostra todos os tipos de linha. */
export function suggest(ctx: SuggestContext, query: string): Suggestion[] {
  const { action } = ctx;
  const full =
    action !== undefined && stepCount(action) >= MAX_STEPS
      ? `A ação já tem ${MAX_STEPS} passos, o máximo`
      : (ctx.accepts === 'effect' || ctx.accepts === 'branch') && (ctx.effects ?? 0) >= MAX_EFFECTS
        ? `A regra já tem ${MAX_EFFECTS} efeitos, o máximo`
        : '';
  if (full !== '') {
    return [
      {
        label: full,
        reason: 'Apague um para pôr outro no lugar',
        piece: null,
      },
    ];
  }
  const { words, amount } = read(query);
  if (words.length === 0) {
    return kinds(ctx);
  }
  const has = (s: Suggestion, all: readonly string[]): boolean => {
    const label = plain(s.label);
    return all.every((word) => label.includes(word));
  };
  const match = (s: Suggestion): boolean => has(s, words);
  // "sala 2" pode ser o nome "Sala 2" ou "Sala" com a quantia 2: quem tem tudo o que se escreveu vem antes.
  const typed = plain(query).split(/\s+/).filter(Boolean);
  const literal = (list: Suggestion[]): Suggestion[] => [
    ...list.filter((s) => has(s, typed)),
    ...list.filter((s) => !has(s, typed)),
  ];
  const ready =
    ctx.accepts === 'condition'
      ? conditions(ctx, amount)
      : [...(action ? steps(ctx, action) : []), ...effects(ctx, amount)];
  return [
    ...literal([...ready, ...kinds(ctx)].filter(match)).slice(0, FITTING),
    ...elsewhere(ctx).filter(match).slice(0, MISFITS),
  ];
}
