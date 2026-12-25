import type { Action, Rule } from '@contract/api_responses';
import type { Step } from './action-edit';
import { MAX_SCREEN_DEPTH, nodeOf, withChildren, withMode, type GroupMode } from './condition-tree';
import type { RuleCondition } from './references';
import {
  fromLine,
  type ConditionLine,
  type Effect,
  type RuleCheck,
  type RuleStep,
  type Tester,
  type Trigger,
} from './rule-edit';

/**
 * O roteiro: uma regra, uma ação ou uma lista de condições vista como linhas com recuo, e as operações sobre elas.
 * Funções puras. Uma linha é achada pela chave, que é a lista em que ela mora e a posição (`when.1.0` é a primeira
 * condição de dentro do grupo da posição 1): por isso toda operação é "leia a lista, mude-a, ponha-a de volta", e uma
 * linha que tem outras dentro (o grupo e o teste) só precisa dizer que listas são as dela.
 */

/** O que o roteiro edita. */
export type ScriptDoc = Rule | Action | readonly RuleCondition[];

/**
 * O que cabe numa linha nova: uma condição; numa regra, um efeito ou teste (`effect`) ou só um efeito, no ramo de um teste
 * (`branch`); numa ação, um passo (`step`) ou um passo de dentro de um teste (`leaf`).
 */
export type Accepts = 'condition' | 'effect' | 'branch' | 'step' | 'leaf';

/** Uma linha nova: o que ela é na campanha. */
export type Piece = RuleCondition | RuleStep | Step;

/** Um lugar para uma linha nova: a lista, a posição nela e o recuo. */
export interface Slot {
  accepts: Accepts;
  list: string;
  at: number;
  depth: number;
  /** No ramo de um teste de regra, quem ele manda testar; fora dele, `null`. */
  tester: Tester | null;
  /** Cabe um grupo aqui? Fundo demais, a tela não o mostraria em linhas. */
  groups: boolean;
}

/** As partes de um roteiro que são só uma palavra ("se", "então", "senão", "se passar"). */
export type ScriptWord = 'conditions' | 'effects' | 'otherwise' | 'steps' | 'on_pass' | 'on_fail';

/** O que há numa linha. */
export type LineBody =
  | { type: 'word'; word: ScriptWord; count: number }
  | { type: 'trigger'; trigger: Trigger }
  | { type: 'condition'; line: ConditionLine }
  | { type: 'group'; mode: GroupMode }
  /** `tester`: no ramo de um teste, quem ele manda testar (ali "essa pessoa" é quem testou). */
  | { type: 'effect'; effect: Effect; tester: Tester | null }
  | { type: 'check'; check: RuleCheck }
  | { type: 'step'; step: Step }
  /** Uma combinação feita no arquivo que a tela não monta; `count` são as condições dela, se é um grupo. */
  | { type: 'closed'; count: number };

/** Uma linha do roteiro. */
export interface ScriptLine {
  key: string;
  depth: number;
  /** Onde ela mora dentro do que se edita, como o servidor a chama (`when.1.of.0`). */
  path: string;
  body: LineBody;
  /** Onde entra a linha escrita a partir desta. */
  next: Slot;
  movable: boolean;
  /** Dá para apagar? Senão, `stuck` diz por quê (vazio nas palavras, que não são linhas de ninguém). */
  removable: boolean;
  stuck: string;
  /** Os lugares no fim de uma parte que acaba nesta linha: o convite visível a acrescentar outra. */
  tails: Slot[];
}

type Item = RuleCondition | RuleStep | Step;
type Branch = 'on_pass' | 'on_fail';

function isConditions(doc: ScriptDoc): doc is readonly RuleCondition[] {
  return Array.isArray(doc);
}

// --- as listas ---------------------------------------------------------------------------

/** A lista de um caminho (`when`, `when.1`, `do`, `otherwise`, `steps`, `steps.0.on_pass`). */
function readList(doc: ScriptDoc, list: string): readonly Item[] {
  const [head = '', ...rest] = list.split('.');
  if (head === 'when') {
    const start = isConditions(doc) ? doc : 'when' in doc ? doc.when : [];
    return rest.reduce<readonly RuleCondition[]>((items, at) => {
      const node = items[Number(at)] && nodeOf(items[Number(at)] as RuleCondition);
      return node && node.type === 'group' ? node.of : [];
    }, start);
  }
  const steps = stepsOf(doc, head);
  const [at, branch] = rest;
  if (at === undefined) {
    return steps;
  }
  const step = steps[Number(at)];
  return step?.effect === 'check' ? step[branch as Branch] : [];
}

/** Uma lista de fora de efeitos ou passos: o "então" ou o "senão" de uma regra, ou os passos de uma ação. */
function stepsOf(doc: ScriptDoc, head: string): readonly (RuleStep | Step)[] {
  if ('steps' in doc) {
    return doc.steps;
  }
  if ('do' in doc) {
    return head === 'otherwise' ? doc.otherwise : doc.do;
  }
  return [];
}

/** O documento com outra lista no lugar da de um caminho; o resto é o mesmo. */
function writeList(doc: ScriptDoc, list: string, items: readonly Item[]): ScriptDoc {
  const [head = '', ...rest] = list.split('.');
  if (head === 'when') {
    const start = readList(doc, 'when') as readonly RuleCondition[];
    const when = inside(start, rest.map(Number), items as readonly RuleCondition[]);
    return isConditions(doc) ? when : ({ ...doc, when } as Rule);
  }
  const [at, branch] = rest;
  const next =
    at === undefined
      ? items
      : stepsOf(doc, head).map((step, i) =>
          i === Number(at) ? { ...step, [branch as string]: items } : step,
        );
  return { ...doc, [head]: next } as unknown as Rule | Action;
}

function inside(
  items: readonly RuleCondition[],
  [at, ...deeper]: readonly number[],
  next: readonly RuleCondition[],
): RuleCondition[] {
  if (at === undefined) {
    return [...next];
  }
  return items.map((item, i) => {
    const node = nodeOf(item);
    return i === at && node.type === 'group'
      ? withChildren(item, inside(node.of, deeper, next))
      : item;
  });
}

/** A lista e a posição de uma linha, ou `null` se ela não é item de lista ("quando", "se", "então"). */
function placeOf(key: string): { list: string; at: number } | null {
  const found = /^(.+)\.(\d+)$/.exec(key);
  return found ? { list: found[1] as string, at: Number(found[2]) } : null;
}

// --- as linhas ---------------------------------------------------------------------------

const STUCK = {
  trigger: 'Toda regra começa por um evento.',
  group: 'É a última do grupo: apague o grupo.',
  effect: 'Toda regra precisa de um efeito.',
  step: 'Toda ação precisa de um passo.',
};

const wordLine = (
  key: string,
  depth: number,
  word: ScriptWord,
  count: number,
  next: Slot,
): ScriptLine => ({
  key,
  depth,
  path: key,
  body: { type: 'word', word, count },
  next,
  movable: false,
  removable: false,
  stuck: '',
  tails: [],
});

/** O convite no fim de uma parte: fica na última linha dela, seja de que nível for. */
function withTail(lines: ScriptLine[], slot: Slot): ScriptLine[] {
  return lines.map((line, i) =>
    i === lines.length - 1 ? { ...line, tails: [...line.tails, slot] } : line,
  );
}

function conditionLines(
  items: readonly RuleCondition[],
  list: string,
  path: string,
  depth: number,
): ScriptLine[] {
  const groups = depth <= MAX_SCREEN_DEPTH;
  const slot = (at: number): Slot => ({
    accepts: 'condition',
    list,
    at,
    depth,
    tester: null,
    groups,
  });
  return items.flatMap((item, i): ScriptLine[] => {
    const node = nodeOf(item);
    const key = `${list}.${i}`;
    const alone = depth > 1 && items.length === 1;
    const line = {
      key,
      depth,
      path: path === '' ? String(i) : `${path}.${i}`,
      next: slot(i + 1),
      movable: items.length > 1,
      removable: !alone,
      stuck: alone ? STUCK.group : '',
      tails: [],
    };
    if (node.type === 'line') {
      return [{ ...line, body: { type: 'condition', line: node.line } }];
    }
    if (node.type === 'other' || !groups) {
      const count = node.type === 'group' ? node.of.length : 0;
      return [{ ...line, body: { type: 'closed', count } }];
    }
    const inner = node.mode === 'none' || node.mode === 'notall' ? 'condition.of' : 'of';
    return [
      {
        ...line,
        body: { type: 'group', mode: node.mode },
        next: {
          accepts: 'condition',
          list: key,
          at: 0,
          depth: depth + 1,
          tester: null,
          groups: depth + 1 <= MAX_SCREEN_DEPTH,
        },
      },
      ...conditionLines(node.of, key, `${line.path}.${inner}`, depth + 1),
    ];
  });
}

/** O "se" com as condições dele: a cabeça, as linhas e o convite no fim. */
function conditionPart(items: readonly RuleCondition[], path: string): ScriptLine[] {
  const slot = (at: number): Slot => ({
    accepts: 'condition',
    list: 'when',
    at,
    depth: 1,
    tester: null,
    groups: true,
  });
  return withTail(
    [
      wordLine('when', 0, 'conditions', items.length, slot(0)),
      ...conditionLines(items, 'when', path, 1),
    ],
    slot(items.length),
  );
}

function ruleLines(rule: Rule): ScriptLine[] {
  const conditions = conditionPart(rule.when, 'when');
  const lines: ScriptLine[] = [
    {
      ...wordLine('on', 0, 'conditions', 0, (conditions[0] as ScriptLine).next),
      body: { type: 'trigger', trigger: rule.on },
      stuck: STUCK.trigger,
    },
    ...conditions,
    ...stepPart(rule.do, 'do', 0, 'effects'),
  ];
  if (rule.otherwise.length > 0) {
    return [...lines, ...stepPart(rule.otherwise, 'otherwise', 0, 'otherwise')];
  }
  // Sem condição a regra sempre vale, e um "senão" nunca rodaria: nem se oferece.
  return rule.when.length === 0
    ? lines
    : withTail(lines, {
        accepts: 'effect',
        list: 'otherwise',
        at: 0,
        depth: 0,
        tester: null,
        groups: false,
      });
}

/** O que cabe numa parte e nos ramos dela: nas regras, efeitos e testes; nas ações, passos. */
const FITS: Record<ScriptWord, Accepts> = {
  conditions: 'condition',
  effects: 'effect',
  otherwise: 'effect',
  steps: 'step',
  on_pass: 'leaf',
  on_fail: 'leaf',
};

/** A linha de um efeito, de um teste ou de um passo. */
function bodyOf(step: RuleStep | Step, accepts: Accepts, tester: Tester | null): LineBody {
  if (accepts === 'step' || accepts === 'leaf') {
    return { type: 'step', step: step as Step };
  }
  return step.effect === 'check'
    ? { type: 'check', check: step as RuleCheck }
    : { type: 'effect', effect: step as Effect, tester };
}

/** Uma lista de efeitos ou passos com a cabeça dela: o "então", o "senão", os da ação, ou os de um ramo de teste. */
function stepPart(
  items: readonly (RuleStep | Step)[],
  list: string,
  depth: number,
  word: ScriptWord,
  accepts = FITS[word],
  tester: Tester | null = null,
): ScriptLine[] {
  const slot = (at: number): Slot => ({
    accepts,
    list,
    at,
    depth: depth + 1,
    tester,
    groups: false,
  });
  // O servidor recusa regra sem "então" e ação sem passo; o "senão" e os ramos podem ficar vazios.
  const stuck = word === 'effects' ? STUCK.effect : word === 'steps' ? STUCK.step : '';
  const alone = stuck !== '' && items.length === 1;
  const inner = accepts === 'effect' ? 'branch' : 'leaf';
  const lines = items.flatMap((step, i): ScriptLine[] => {
    const key = `${list}.${i}`;
    const line: ScriptLine = {
      key,
      depth: depth + 1,
      path: key,
      body: bodyOf(step, accepts, tester),
      next: slot(i + 1),
      movable: items.length > 1,
      removable: !alone,
      stuck: alone ? stuck : '',
      tails: [],
    };
    const testing = step.effect === 'check' && 'target' in step ? step.target : null;
    return step.effect === 'check'
      ? [
          line,
          ...stepPart(step.on_pass, `${key}.on_pass`, depth + 2, 'on_pass', inner, testing),
          ...stepPart(step.on_fail, `${key}.on_fail`, depth + 2, 'on_fail', inner, testing),
        ]
      : [line];
  });
  return withTail(
    [wordLine(list, depth, word, items.length, slot(0)), ...lines],
    slot(items.length),
  );
}

/** As linhas de um documento, na ordem em que se leem. */
export function linesOf(doc: ScriptDoc): ScriptLine[] {
  if (isConditions(doc)) {
    return conditionPart(doc, '');
  }
  return 'steps' in doc ? stepPart(doc.steps, 'steps', 0, 'steps') : ruleLines(doc);
}

// --- as operações ------------------------------------------------------------------------

/** O documento depois de uma operação, e a chave da linha com que ela terminou. */
export interface Edited {
  doc: ScriptDoc;
  key: string;
}

/** Põe uma linha nova num lugar. */
export function insertPiece(doc: ScriptDoc, slot: Slot, piece: Piece): Edited {
  const items = readList(doc, slot.list);
  const next = [...items.slice(0, slot.at), piece, ...items.slice(slot.at)];
  return { doc: writeList(doc, slot.list, next), key: `${slot.list}.${slot.at}` };
}

/** O que uma linha editada pode virar: o que a lacuna dela devolve. */
export type LineValue = Trigger | ConditionLine | GroupMode | RuleStep | Step;

/** Troca o que há numa linha: o evento, a condição, o modo do grupo, o efeito ou o passo. */
export function replaceLine(doc: ScriptDoc, key: string, value: LineValue): ScriptDoc {
  if (key === 'on') {
    return { ...doc, on: value } as Rule;
  }
  const place = placeOf(key);
  if (place === null) {
    return doc;
  }
  const next = readList(doc, place.list).map((item, i): Item => {
    if (i !== place.at) {
      return item;
    }
    if (typeof value === 'string') {
      return withMode(item as RuleCondition, value);
    }
    return 'negated' in value ? fromLine(value) : (value as Item);
  });
  return writeList(doc, place.list, next);
}

/** Sobe (-1) ou desce (1) uma linha dentro da lista dela; `null` se não há para onde. */
export function moveLine(doc: ScriptDoc, key: string, delta: -1 | 1): Edited | null {
  const place = placeOf(key);
  if (place === null) {
    return null;
  }
  const items = [...readList(doc, place.list)];
  const to = place.at + delta;
  if (to < 0 || to >= items.length) {
    return null;
  }
  const [moved] = items.splice(place.at, 1);
  items.splice(to, 0, moved as Item);
  return { doc: writeList(doc, place.list, items), key: `${place.list}.${to}` };
}

/** Apaga uma linha, com tudo que há dentro; `null` se ela não pode sair. */
export function removeLine(doc: ScriptDoc, key: string): ScriptDoc | null {
  const place = placeOf(key);
  if (place === null || linesOf(doc).find((l) => l.key === key)?.removable !== true) {
    return null;
  }
  return writeList(
    doc,
    place.list,
    readList(doc, place.list).filter((_, i) => i !== place.at),
  );
}

/** As linhas de `from` no documento `into`: o nome, a descrição e o resto ficam os de `into` (é o que desfazer usa). */
export function withLinesOf(into: ScriptDoc, from: ScriptDoc): ScriptDoc {
  if (isConditions(into) || isConditions(from)) {
    return from;
  }
  if ('steps' in into && 'steps' in from) {
    return { ...into, steps: from.steps };
  }
  if ('on' in into && 'on' in from) {
    return { ...into, on: from.on, when: from.when, do: from.do, otherwise: from.otherwise };
  }
  return into;
}
