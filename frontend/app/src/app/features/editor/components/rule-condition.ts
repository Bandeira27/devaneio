import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import {
  fromMeasure,
  isMeasure,
  measureOf,
  type ConditionLine,
  type Measure,
  type SimpleCondition,
} from '@shared/game/rule-edit';
import { DvBlank, type BlankOption } from '@shared/ui/blank/blank';
import { DvBlankField } from '@shared/ui/blank/blank-field';
import type { RuleVocabulary } from './rule-vocabulary';

/** De quem a condição pergunta, como a lacuna o lê (a negação mora no sujeito). */
type Holder = 'actor' | 'any' | 'none' | 'every' | 'notall' | `npc:${string}`;

const NPC_HIDDEN = 'os jogadores não veem os atributos dos NPCs';

/**
 * Uma condição do "se" numa linha com lacunas: o tipo é fixo (para trocar, tira-se e põe-se outra); as lacunas trocam o
 * item, o "não" (no verbo, ou no sujeito das que perguntam de alguém: "nenhum personagem", "nem todos os personagens") e o
 * número. O marco escolhe o ponto e o "não" numa lacuna só; recursos e atributos são a mesma linha.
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
    { value: 'least', label: 'de pelo menos' },
    { value: 'most', label: 'de no máximo' },
  ];
  protected readonly points: BlankOption[] = [
    { value: 'beat_active', label: 'estiver em andamento' },
    { value: 'beat_done', label: 'estiver concluído' },
    { value: 'beat_failed', label: 'tiver falhado' },
    { value: 'beat_active:not', label: 'não estiver em andamento' },
    { value: 'beat_done:not', label: 'não estiver concluído' },
    { value: 'beat_failed:not', label: 'não tiver falhado' },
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

  /** De que personagem a condição pergunta: "essa pessoa" só quando o gatilho afeta alguém. */
  protected readonly people = computed<BlankOption[]>(() => [
    {
      value: 'actor',
      label: 'essa pessoa',
      disabled: !this.actor(),
      hint: !this.actor()
        ? 'Este gatilho não afeta ninguém'
        : this.ofCharacter()
          ? 'Quem o evento afetou; se for um NPC, não vale'
          : 'Quem o evento afetou',
    },
    { value: 'any', label: 'algum personagem' },
    { value: 'none', label: 'nenhum personagem' },
    { value: 'every', label: 'todos os personagens' },
    { value: 'notall', label: 'nem todos os personagens' },
  ]);
  /** As mesmas pessoas e os NPCs, que também têm recursos. */
  protected readonly holders = computed<BlankOption[]>(() => [
    ...this.people(),
    ...this.vocabulary().npcs.map((n) => ({ value: `npc:${n.value}`, label: n.label })),
  ]);
  protected readonly plural = computed(() => ['every', 'notall'].includes(this.holder()));

  /** A condição de número (recurso ou atributo) como a linha a mostra, ou `null` se é de outro tipo. */
  protected readonly measure = computed<Measure | null>(() => {
    const c = this.c();
    return isMeasure(c) ? measureOf(c) : null;
  });
  private readonly attributeIds = computed(() => this.vocabulary().attributes.map((a) => a.value));
  /** Pergunta algo que só personagem tem para mostrar: um item ou um atributo. */
  private readonly ofCharacter = computed(
    () =>
      this.c().kind === 'carries_item' || this.attributeIds().includes(this.measure()?.stat ?? ''),
  );

  /** Recursos e atributos, com o nome do que são; os atributos de um NPC vêm com o motivo de não valerem. */
  protected readonly stats = computed<BlankOption[]>(() => [
    ...this.vocabulary().publicResources.map((r) => ({ ...r, hint: r.hint ?? 'recurso' })),
    ...this.vocabulary().attributes.map((a) =>
      this.measure()?.who === 'npc'
        ? { ...a, disabled: true, hint: NPC_HIDDEN }
        : { ...a, hint: 'atributo' },
    ),
  ]);
  protected readonly statProblem = computed(() =>
    this.measure()?.who === 'npc' && this.ofCharacter() ? NPC_HIDDEN : '',
  );

  /** O que dá para carregar; um item escrito noutro lugar (o arquivo da campanha) continua valendo e aparece. */
  protected readonly items = computed<BlankOption[]>(() => {
    const { carried } = this.vocabulary();
    const c = this.c();
    const item = c.kind === 'carries_item' ? c.item : '';
    return item === '' || carried.some((o) => o.value === item)
      ? carried
      : [...carried, { value: item, label: item, hint: 'fora do sistema e do kit inicial' }];
  });

  protected readonly holder = computed<Holder>(() => {
    const c = this.c();
    if (!('who' in c)) {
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
    'who' in this.c() && this.holder() === 'actor' && !this.actor()
      ? 'este gatilho não afeta ninguém'
      : '',
  );

  protected patch(patch: Partial<SimpleCondition>): void {
    this.edited.emit({ ...this.line(), condition: { ...this.c(), ...patch } as SimpleCondition });
  }

  protected negate(value: string): void {
    this.edited.emit({ ...this.line(), negated: value === 'not' });
  }

  protected setPoint(value: string): void {
    const [kind = '', not] = value.split(':');
    this.edited.emit({
      condition: { ...this.c(), kind } as SimpleCondition,
      negated: not !== undefined,
    });
  }

  /** O turno; o que não é inteiro não muda nada (o campo marca). */
  protected setTurn(text: string): void {
    if (/^\d+$/.test(text.trim())) {
      this.patch({ turn: Number(text) });
    }
  }

  protected setValue(text: string): void {
    if (/^\d+$/.test(text.trim())) {
      this.setMeasure({ value: Number(text) });
    }
  }

  protected setMeasure(patch: Partial<Measure>, negated = this.line().negated): void {
    const measure = this.measure();
    if (measure === null) {
      return;
    }
    const next = { ...measure, ...patch };
    // Um atributo que o sistema de agora não tem continua atributo enquanto não se escolhe outro no lugar.
    const attribute =
      this.attributeIds().includes(next.stat) || (measure.attribute && next.stat === measure.stat);
    this.edited.emit({ condition: fromMeasure({ ...next, attribute }), negated });
  }

  /**
   * Troca de quem se pergunta. "nenhum" e "nem todos" são o "não" do sujeito; de uma pessoa ou NPC para outro, o "não" fica;
   * do grupo para um deles, começa sem.
   */
  protected setHolder(value: string): void {
    const group = value === 'every' || value === 'notall' ? 'every_character' : 'any_character';
    const who = value.startsWith('npc:') ? 'npc' : value === 'actor' ? 'actor' : group;
    const now = this.holder();
    const single = who !== group && (now === 'actor' || now.startsWith('npc:'));
    const negated = value === 'none' || value === 'notall' || (single && this.line().negated);
    if (this.measure() !== null) {
      this.setMeasure({ who, npc_id: who === 'npc' ? value.slice(4) : null }, negated);
    } else {
      this.edited.emit({ condition: { ...this.c(), who } as SimpleCondition, negated });
    }
  }
}
