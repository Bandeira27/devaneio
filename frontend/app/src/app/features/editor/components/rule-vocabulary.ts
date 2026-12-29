import type { FormulaName } from '@shared/game/formula-names';
import type { Campaign, RulesView } from '@contract/api_responses';
import { carriable } from '@shared/game/rule-edit';
import type { Condition, RuleCondition } from '@shared/game/references';
import type { ScriptDoc } from '@shared/game/script';
import type { BlankOption } from '@shared/ui/blank/blank';

/**
 * As escolhas que as lacunas de uma regra oferecem, já em palavras: os lugares, NPCs, marcos, fatos, habilidades, itens
 * e recursos que a campanha e o sistema têm. Recurso que nem todos veem vem desabilitado com o motivo em `publicResources`
 * (gatilho, condição) e liberado em `resources` (alvo de efeito, que não expõe o valor).
 */
export interface RuleVocabulary {
  locations: BlankOption[];
  npcs: BlankOption[];
  /** Os assuntos de conversa de cada NPC (pelo id dele): o gatilho "falar com" escolhe entre os de um NPC só. */
  topics: Record<string, BlankOption[]>;
  /** Os assuntos com teste, como `npc/assunto`: só neles o resultado do teste faz sentido no gatilho "falar com". */
  testedTopics: ReadonlySet<string>;
  beats: BlankOption[];
  facts: BlankOption[];
  skills: BlankOption[];
  items: BlankOption[];
  /** O que um personagem pode carregar: os itens do sistema e os do kit inicial, cada um com a origem. */
  carried: BlankOption[];
  attributes: BlankOption[];
  resources: BlankOption[];
  publicResources: BlankOption[];
  /** Quantias prontas: dados para rolar, e os nomes que entram em contas. */
  amounts: BlankOption[];
  /** Os atributos e recursos que uma conta pode citar (os que todos veem). */
  formulaNames: FormulaName[];
}

const HIDDEN = 'Nem todos veem: aqui o valor se revelaria';

/** Os dados que o campo de quantia oferece; qualquer outro (3d8) se escreve. */
const DICE: readonly (readonly [string, string])[] = [
  ['1d4', 'sorteia de 1 a 4'],
  ['1d6', 'sorteia de 1 a 6'],
  ['1d8', 'sorteia de 1 a 8'],
  ['1d10', 'sorteia de 1 a 10'],
  ['1d12', 'sorteia de 1 a 12'],
  ['2d6', 'soma dois dados, de 2 a 12'],
];

/** O vocabulário de uma campanha com o sistema dela (sem o sistema ainda, as listas dele vêm vazias). */
export function vocabulary(campaign: Campaign, rules: RulesView | null): RuleVocabulary {
  const resources = [...(rules?.resources ?? []), ...campaign.resources];
  const names = [
    ...(rules?.attributes ?? []),
    ...resources.filter((r) => r.visible_to === 'all'),
  ].map(({ id, name, min, max }) => ({ id, name: name || id, min, max }));
  const weapons = (rules?.weapons ?? []).map((w) => ({ value: w.id, label: w.name }));
  const shortFact = (text: string): string =>
    text.length > 40 ? `${text.slice(0, 39).trimEnd()}…` : text;
  return {
    locations: campaign.locations.map((l) => ({ value: l.id, label: l.name || '(sem nome)' })),
    npcs: campaign.npcs.map((n) => ({ value: n.id, label: n.name || '(sem nome)' })),
    topics: Object.fromEntries(
      campaign.npcs.map((n) => [
        n.id,
        (n.talk?.topics ?? []).map((t) => ({ value: t.id, label: `«${t.label || t.id}»` })),
      ]),
    ),
    testedTopics: new Set(
      campaign.npcs.flatMap((n) =>
        (n.talk?.topics ?? []).filter((t) => t.check !== null).map((t) => `${n.id}/${t.id}`),
      ),
    ),
    beats: campaign.beats.map((b) => ({ value: b.id, label: `«${b.title || 'sem título'}»` })),
    facts: campaign.facts.map((f) => ({
      value: f.id,
      label: `«${shortFact(f.text || 'sem texto')}»`,
    })),
    skills: (rules?.skills ?? []).map((s) => ({ value: s.id, label: s.name })),
    items: weapons,
    carried: carriable(
      campaign,
      weapons.map((w) => w.value),
    ).map((item) => {
      const weapon = weapons.find((w) => w.value === item);
      return weapon
        ? { ...weapon, hint: 'do sistema' }
        : { value: item, label: item, hint: 'do kit inicial' };
    }),
    attributes: (rules?.attributes ?? []).map((a) => ({ value: a.id, label: a.name })),
    resources: resources.map((r) => ({ value: r.id, label: r.name || '(sem nome)' })),
    publicResources: resources.map((r) =>
      r.visible_to === 'all'
        ? { value: r.id, label: r.name || '(sem nome)' }
        : { value: r.id, label: r.name || '(sem nome)', disabled: true, hint: HIDDEN },
    ),
    amounts: [
      ...DICE.map(([value, hint]) => ({ value, label: value, hint })),
      ...names.map((n) => ({
        value: n.id,
        label: `valor de ${n.name}`,
        hint: `de ${n.min} a ${n.max}, conforme a ficha`,
      })),
    ],
    formulaNames: names,
  };
}

/** Uma lista com uma escolha "qualquer" na frente (o filtro ausente do gatilho). */
export function withAny(label: string, options: readonly BlankOption[]): BlankOption[] {
  return [{ value: '', label }, ...options];
}

/** A condição não cita "essa pessoa" em nível nenhum (então também vale como condição de marco ou fato)? */
function withoutActor(condition: RuleCondition): condition is Condition {
  switch (condition.kind) {
    case 'resource_at_least':
    case 'resource_at_most':
    case 'attribute_at_least':
    case 'attribute_at_most':
    case 'carries_item':
      return condition.who !== 'actor';
    case 'any':
    case 'all':
      return condition.of.every(withoutActor);
    case 'not':
      return withoutActor(condition.condition);
    default:
      return true;
  }
}

/** Uma regra ou ação sem nome, como as telas a chamam (o id não é para o autor). */
export const UNNAMED = '(sem nome)';

/**
 * As condições de um marco, fato ou assunto que um roteiro devolve. Fora de uma regra ele não oferece "essa pessoa"; se
 * uma chegasse aqui mesmo assim, ficaria de fora em vez de virar uma condição que o servidor recusaria.
 */
export function conditionsOf(doc: ScriptDoc): Condition[] {
  return Array.isArray(doc) ? (doc as readonly RuleCondition[]).filter(withoutActor) : [];
}
