import type { Campaign, RulesView } from '@contract/api_responses';
import type { BlankOption } from '@shared/ui/blank/blank';

/** Quem a condição olha: "nenhum" e "nem todos" são o "não" do sujeito; um NPC vem como `npc:<id>`. */
export type Who = string;

/** Uma condição de um dos tipos novos, como o protótipo a guarda (não é o formato da campanha). */
export type NewLine =
  | { kind: 'fact'; fact: string; not: boolean }
  | { kind: 'item'; who: Who; item: string }
  | { kind: 'hostile'; npc: string; not: boolean }
  | { kind: 'beat'; beat: string; state: string; not: boolean }
  | { kind: 'stat'; who: Who; stat: string; bound: string; value: string };

/** As escolhas das lacunas, tiradas da campanha e do sistema. */
export interface Words {
  facts: BlankOption[];
  npcs: BlankOption[];
  beats: BlankOption[];
  items: BlankOption[];
  resources: BlankOption[];
  attributes: BlankOption[];
}

export const PEOPLE: BlankOption[] = [
  { value: 'any', label: 'algum personagem' },
  { value: 'none', label: 'nenhum personagem' },
  { value: 'every', label: 'todos os personagens' },
  { value: 'notall', label: 'nem todos os personagens' },
];

const NPC_HIDDEN = 'Os jogadores não veem os atributos dos NPCs';

/** As escolhas de uma campanha: os itens são os do sistema e os do kit inicial, sem repetir. */
export function wordsOf(campaign: Campaign, rules: RulesView | null): Words {
  const weapons = (rules?.weapons ?? []).map((w) => ({
    value: w.id,
    label: w.name,
    hint: 'do sistema',
  }));
  const known = new Set(weapons.flatMap((w) => [w.value, w.label]));
  return {
    facts: campaign.facts.map((f) => ({ value: f.id, label: `«${f.text}»` })),
    npcs: campaign.npcs.map((n) => ({ value: n.id, label: n.name })),
    beats: campaign.beats.map((b) => ({ value: b.id, label: `«${b.title}»` })),
    items: [
      ...campaign.starting_kit
        .filter((item) => !known.has(item))
        .map((item) => ({ value: item, label: item, hint: 'do kit inicial' })),
      ...weapons,
    ],
    resources: [...(rules?.resources ?? []), ...campaign.resources]
      .filter((r) => r.visible_to === 'all')
      .map((r) => ({ value: r.id, label: r.name, hint: 'recurso' })),
    attributes: (rules?.attributes ?? []).map((a) => ({
      value: a.id,
      label: a.name,
      hint: 'atributo',
    })),
  };
}

/** O que dá para medir em alguém: num NPC, os atributos aparecem com o motivo de não valerem. */
export function statsFor(who: Who, words: Words): BlankOption[] {
  const attributes = who.startsWith('npc:')
    ? words.attributes.map((a) => ({ ...a, disabled: true, hint: NPC_HIDDEN }))
    : words.attributes;
  return [...words.resources, ...attributes];
}

/** Por que a escolha não vale para quem se escolheu, ou vazio. */
export function statProblem(who: Who, stat: string, words: Words): string {
  const hidden = who.startsWith('npc:') && words.attributes.some((a) => a.value === stat);
  return hidden ? 'os jogadores não veem os atributos dos NPCs' : '';
}

/** O que "+ condição" sugere para os tipos novos, com o que cada escolha põe no roteiro. */
export function suggestions(words: Words): { label: string; line: NewLine }[] {
  const states = [
    ['active', 'em andamento'],
    ['done', 'concluído'],
    ['failed', 'falhado'],
  ] as const;
  return [
    ...words.npcs.map((n) => ({
      label: `${n.label} estiver hostil`,
      line: { kind: 'hostile', npc: n.value, not: false } as const,
    })),
    ...words.facts.map((f) => ({
      label: `o fato ${f.label} já tiver sido revelado`,
      line: { kind: 'fact', fact: f.value, not: false } as const,
    })),
    ...words.items.map((i) => ({
      label: `algum personagem carregar ${i.label}`,
      line: { kind: 'item', who: 'any', item: i.value } as const,
    })),
    ...words.beats.flatMap((b) =>
      states.map(([state, text]) => ({
        label: `o marco ${b.label} ${state === 'failed' ? 'tiver' : 'estiver'} ${text}`,
        line: { kind: 'beat', beat: b.value, state, not: false } as const,
      })),
    ),
    ...[...words.resources, ...words.attributes].map((s) => ({
      label: `algum personagem tiver ${s.label} de pelo menos 1`,
      line: { kind: 'stat', who: 'any', stat: s.value, bound: 'least', value: '1' } as const,
    })),
  ];
}
