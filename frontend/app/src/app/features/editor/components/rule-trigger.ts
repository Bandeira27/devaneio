import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import {
  TRIGGERS,
  newTrigger,
  triggerKind,
  type Trigger,
  type TriggerKind,
} from '@shared/game/rule-edit';
import { DvBlank, type BlankOption } from '@shared/ui/blank/blank';
import { withAny, type RuleVocabulary } from './rule-vocabulary';

/**
 * O "quando" de uma regra numa frase com lacunas: o tipo de gatilho e os filtros dele (para onde, qual habilidade, qual
 * recurso...). Trocar o tipo recomeça os filtros; cada filtro tem uma escolha "qualquer". Avisa com `edited`.
 */
@Component({
  selector: 'dv-rule-trigger',
  imports: [DvBlank],
  templateUrl: './rule-trigger.html',
  styleUrl: './rule-line.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RuleTrigger {
  readonly trigger = input.required<Trigger>();
  readonly vocabulary = input.required<RuleVocabulary>();
  readonly edited = output<Trigger>();

  protected readonly kinds = TRIGGERS.map((t) => ({ value: t.kind, label: t.label, text: t.head }));
  protected readonly kind = computed(() => triggerKind(this.trigger()));
  protected readonly withAny = withAny;

  protected readonly results = [
    { value: '', label: 'com qualquer resultado' },
    { value: 'yes', label: 'e passar' },
    { value: 'no', label: 'e falhar' },
  ];
  protected readonly talkResults = [
    { value: '', label: 'com qualquer resultado' },
    { value: 'yes', label: 'passando no teste' },
    { value: 'no', label: 'falhando no teste' },
  ];
  protected readonly directions = [
    { value: '', label: 'ganhar ou perder' },
    { value: 'up', label: 'ganhar' },
    { value: 'down', label: 'perder' },
  ];
  protected readonly itemEvents = [
    { value: 'item_gained', label: 'receber' },
    { value: 'item_lost', label: 'perder' },
  ];
  protected readonly beatEvents = [
    { value: 'beat_activated', label: 'começar' },
    { value: 'beat_done', label: 'for concluído' },
    { value: 'beat_failed', label: 'falhar' },
  ];

  /** O valor de um filtro como a lacuna o lê (`null` é a escolha "qualquer", `''`). */
  protected text(value: string | boolean | null | undefined): string {
    if (value === true) {
      return 'yes';
    }
    if (value === false) {
      return 'no';
    }
    return value ?? '';
  }

  protected setKind(kind: string): void {
    if (kind !== this.kind()) {
      this.edited.emit(newTrigger(kind as TriggerKind));
    }
  }

  /** O mesmo gatilho com um filtro trocado (`''` volta a "qualquer"). */
  protected set(field: string, value: string): void {
    const nullable = value === '' ? null : value;
    const passed = { yes: true, no: false }[value] ?? null;
    this.edited.emit({
      ...this.trigger(),
      [field]: field === 'passed' ? passed : nullable,
    } as Trigger);
  }

  /** Trocar o NPC de "falar com" esquece o assunto: ele era de outro NPC. */
  protected setNpc(value: string): void {
    this.edited.emit({
      ...this.trigger(),
      npc_id: value === '' ? null : value,
      topic_id: null,
      passed: null, // o resultado é de um assunto com teste
    } as Trigger);
  }

  /** Trocar o assunto para um sem teste (ou para qualquer um) esquece o resultado: ele nunca valeria. */
  protected setTopic(value: string): void {
    const trigger = this.trigger() as Extract<Trigger, { event: 'talk' }>;
    const tested = value === '' || this.vocabulary().testedTopics.has(`${trigger.npc_id}/${value}`);
    this.edited.emit({
      ...trigger,
      topic_id: value === '' ? null : value,
      passed: tested && value !== '' ? trigger.passed : null,
    });
  }

  /** Os assuntos que o NPC escolhido oferece (sem NPC, nenhum: o assunto é de um NPC). */
  protected topicsOf(npcId: string | null | undefined): BlankOption[] {
    return npcId ? (this.vocabulary().topics[npcId] ?? []) : [];
  }

  /** Item e marco mudam de evento pela segunda lacuna ("receber"/"perder", "começar"/"for concluído"/"falhar"). */
  protected setEvent(event: string): void {
    this.edited.emit({ ...this.trigger(), event } as Trigger);
  }
}
