import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { ConditionLine, SimpleCondition } from '@shared/game/rule-edit';
import { DvBlank, type BlankOption } from '@shared/ui/blank/blank';
import { DvBlankField } from '@shared/ui/blank/blank-field';
import type { RuleVocabulary } from './rule-vocabulary';

/** Quem tem o recurso numa condição de recurso, como a lacuna o lê (a negação mora no sujeito). */
type Holder = 'actor' | 'any' | 'none' | 'every' | 'notall' | `npc:${string}`;

/**
 * Uma condição do "se" numa linha com lacunas: o tipo é fixo (para trocar, tira-se e põe-se outra); as lacunas trocam o
 * item, o "não" (no verbo, ou no sujeito da de recurso: "nenhum personagem", "nem todos os personagens") e o número.
 * `actor` diz se "essa pessoa" vale (o gatilho afeta alguém). Avisa com `edited`; `remove` pede para tirá-la.
 */
@Component({
  selector: 'dv-rule-condition',
  imports: [DvBlank, DvBlankField],
  templateUrl: './rule-condition.html',
  styleUrl: './rule-line.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RuleCondition {
  readonly line = input.required<ConditionLine>();
  readonly actor = input.required<boolean>();
  readonly vocabulary = input.required<RuleVocabulary>();
  /** O que o servidor disse desta condição (vai à primeira lacuna dela, escrito ao lado e ligado a ela). */
  readonly problem = input('');
  readonly edited = output<ConditionLine>();

  protected readonly c = computed(() => this.line().condition);
  protected readonly negations = (yes: string, no: string): BlankOption[] => [
    { value: '', label: yes },
    { value: 'not', label: no },
  ];
  protected readonly bounds = [
    { value: 'resource_at_least', label: 'de pelo menos' },
    { value: 'resource_at_most', label: 'de no máximo' },
  ];
  protected readonly turnBounds = [
    { value: '', label: 'pelo menos o' },
    { value: 'not', label: 'antes do' },
  ];
  protected readonly checkers = [
    { value: '', label: 'algum personagem' },
    { value: 'not', label: 'nenhum personagem' },
  ];

  /** Onde o teste foi feito; na frase, o lugar vem com o "em". */
  protected readonly places = computed<BlankOption[]>(() => [
    { value: '', label: 'em qualquer lugar' },
    ...this.vocabulary().locations.map((l) => ({ ...l, text: `em ${l.label}` })),
  ]);

  /** Quem pode ter o recurso: "essa pessoa" só quando o gatilho afeta alguém. */
  protected readonly holders = computed<BlankOption[]>(() => [
    this.actor()
      ? { value: 'actor', label: 'essa pessoa', hint: 'Quem o evento afetou' }
      : {
          value: 'actor',
          label: 'essa pessoa',
          disabled: true,
          hint: 'Este gatilho não afeta ninguém',
        },
    { value: 'any', label: 'algum personagem' },
    { value: 'none', label: 'nenhum personagem' },
    { value: 'every', label: 'todos os personagens' },
    { value: 'notall', label: 'nem todos os personagens' },
    ...this.vocabulary().npcs.map((n) => ({ value: `npc:${n.value}`, label: n.label })),
  ]);

  protected readonly holder = computed<Holder>(() => {
    const c = this.c();
    if (c.kind !== 'resource_at_least' && c.kind !== 'resource_at_most') {
      return 'any';
    }
    const negated = this.line().negated;
    switch (c.who) {
      case 'any_character':
        return negated ? 'none' : 'any';
      case 'every_character':
        return negated ? 'notall' : 'every';
      case 'npc':
        return `npc:${c.npc_id ?? ''}`;
      case 'actor':
        return 'actor';
    }
  });

  /** "essa pessoa" que ficou para trás quando o gatilho mudou. */
  protected readonly holderProblem = computed(() =>
    this.holder() === 'actor' && !this.actor() ? 'este gatilho não afeta ninguém' : '',
  );

  protected patch(patch: Partial<SimpleCondition>): void {
    this.edited.emit({ ...this.line(), condition: { ...this.c(), ...patch } as SimpleCondition });
  }

  protected negate(value: string): void {
    this.edited.emit({ ...this.line(), negated: value === 'not' });
  }

  /** O número da condição; o que não é inteiro não muda nada (o campo marca). */
  protected setNumber(field: 'turn' | 'value', text: string): void {
    if (/^\d+$/.test(text.trim())) {
      this.patch({ [field]: Number(text) } as Partial<SimpleCondition>);
    }
  }

  protected setHolder(value: string): void {
    const c = this.c();
    if (c.kind !== 'resource_at_least' && c.kind !== 'resource_at_most') {
      return;
    }
    const base = { ...c, npc_id: null };
    const next: Record<string, ConditionLine> = {
      actor: { condition: { ...base, who: 'actor' }, negated: false },
      any: { condition: { ...base, who: 'any_character' }, negated: false },
      none: { condition: { ...base, who: 'any_character' }, negated: true },
      every: { condition: { ...base, who: 'every_character' }, negated: false },
      notall: { condition: { ...base, who: 'every_character' }, negated: true },
    };
    this.edited.emit(
      next[value] ?? {
        condition: { ...c, who: 'npc', npc_id: value.slice(4) },
        negated: false, // "nenhum"/"nem todos" é do sujeito: um NPC começa sem "não"
      },
    );
  }

  protected setBound(kind: string): void {
    this.patch({ kind } as Partial<SimpleCondition>);
  }
}
