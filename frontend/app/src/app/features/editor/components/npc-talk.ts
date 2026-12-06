import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import type { NpcTalk, Topic } from '@contract/api_responses';
import { replaceAt } from '@shared/game/campaign-edit';
import {
  MAX_TOPICS,
  choiceOf,
  newTopic,
  withCheck,
  withChoice,
  type TalkChoice,
} from '@shared/game/talk-edit';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvListEditor } from '@shared/ui/list-editor/list-editor';
import { DvSelect, type SelectOption } from '@shared/ui/select/select';
import { EditorStore } from '../editor.store';
import { CheckList } from './check-list';
import { ConditionTree } from './condition-tree';
import { asTree, fromTree } from './rule-vocabulary';

const MODES: SelectOption[] = [
  { value: 'none', label: 'Não conversa' },
  { value: 'lines', label: 'Só as falas que eu escrevo' },
  { value: 'free', label: 'O mestre de IA conversa livremente' },
  { value: 'both', label: 'Minhas falas, adaptadas à voz pelo mestre de IA' },
];

const FLAGS: SelectOption[] = [
  { value: 'once', label: 'Só vale uma vez para o grupo' },
  { value: 'parley', label: 'Vale mesmo com o NPC hostil' },
  { value: 'costs_action', label: 'Gasta a ação do turno' },
];

/**
 * A conversa de um NPC: como ele conversa (só as falas do autor, só o mestre de IA, ou os dois), a voz e os assuntos.
 * Cada assunto tem o rótulo que o jogador vê, a fala, as marcas (uma vez, hostil, gasta a ação), um teste opcional
 * (habilidade e dificuldade, com a fala de falha) e as condições que o liberam. O que a conversa muda não mora aqui:
 * são as regras com o gatilho "falar com". `talk` é de duas vias com o NPC; `index` diz onde ele está na campanha.
 */
@Component({
  selector: 'dv-npc-talk',
  imports: [CheckList, ConditionTree, DvDisclosure, DvField, DvInput, DvListEditor, DvSelect],
  templateUrl: './npc-talk.html',
  styleUrl: './npc-talk.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NpcTalkEditor {
  readonly talk = input.required<NpcTalk | null>();
  readonly index = input.required<number>();
  readonly talkChange = output<NpcTalk | null>();

  protected readonly store = inject(EditorStore);
  protected readonly modes = MODES;
  protected readonly flags = FLAGS;
  protected readonly maxTopics = MAX_TOPICS;
  protected readonly fieldValue = fieldValue;
  protected readonly asTree = asTree;
  protected readonly fromTree = fromTree;
  protected readonly choices = this.store.conditionChoices;
  protected readonly words = this.store.vocabulary;
  protected readonly choice = computed<TalkChoice>(() => choiceOf(this.talk()));
  protected readonly path = computed(() => `npcs.${this.index()}.talk`);
  /** Só dá para pedir teste se o sistema tem habilidade e dificuldade (o servidor recusa um teste sem elas). */
  protected readonly canTest = computed(
    () =>
      (this.store.rules()?.skills.length ?? 0) > 0 &&
      (this.store.rules()?.difficulties.length ?? 0) > 0,
  );
  protected readonly skills = computed<SelectOption[]>(() => [
    { value: '', label: '(sem teste)' },
    ...(this.canTest() ? (this.store.rules()?.skills ?? []) : []).map((s) => ({
      value: s.id,
      label: s.name,
    })),
  ]);
  protected readonly difficulties = computed<SelectOption[]>(() =>
    (this.store.rules()?.difficulties ?? []).map((d) => ({ value: d.id, label: d.name })),
  );

  protected readonly nameOf = (topic: Topic): string => topic.label || topic.id;

  protected setChoice(value: string): void {
    const before = this.store.campaign();
    const had = this.talk();
    this.talkChange.emit(withChoice(had, value as TalkChoice));
    if (
      value === 'none' &&
      before !== null &&
      had !== null &&
      (had.voice !== '' || had.topics.length > 0)
    ) {
      this.store.offerUndo('Conversa tirada: a voz e os assuntos saíram do NPC.', before);
    }
  }

  protected setVoice(voice: string): void {
    this.patch({ voice });
  }

  protected add(): void {
    const talk = this.talk();
    if (talk !== null) {
      this.patch({ topics: [...talk.topics, newTopic(talk.topics.map((t) => t.id))] });
    }
  }

  protected remove(at: number): void {
    const talk = this.talk();
    if (talk !== null) {
      this.patch({ topics: talk.topics.filter((_, i) => i !== at) });
    }
  }

  protected move(at: number, delta: -1 | 1): void {
    const talk = this.talk();
    const to = at + delta;
    if (talk === null || to < 0 || to >= talk.topics.length) {
      return;
    }
    const topics = [...talk.topics];
    [topics[at], topics[to]] = [topics[to] as Topic, topics[at] as Topic];
    this.patch({ topics });
  }

  protected edit(at: number, topic: Topic, change: Partial<Topic>): void {
    const talk = this.talk();
    if (talk !== null) {
      this.patch({ topics: replaceAt(talk.topics, at, { ...topic, ...change }) });
    }
  }

  protected setSkill(at: number, topic: Topic, skill: string): void {
    const fallback =
      this.difficulties().find((d) => d.value === 'normal')?.value ??
      this.difficulties()[0]?.value ??
      '';
    const next = withCheck(topic, skill, fallback);
    this.edit(at, topic, { check: next.check, text_fail: next.text_fail });
  }

  protected setDifficulty(at: number, topic: Topic, difficulty: string): void {
    if (topic.check !== null) {
      this.edit(at, topic, { check: { ...topic.check, difficulty } });
    }
  }

  protected flagsOf(topic: Topic): string[] {
    return FLAGS.map((f) => f.value).filter((f) => topic[f as 'once' | 'parley' | 'costs_action']);
  }

  protected setFlags(at: number, topic: Topic, selected: readonly string[]): void {
    this.edit(at, topic, {
      once: selected.includes('once'),
      parley: selected.includes('parley'),
      costs_action: selected.includes('costs_action'),
    });
  }

  private patch(change: Partial<NpcTalk>): void {
    const talk = this.talk();
    if (talk !== null) {
      this.talkChange.emit({ ...talk, ...change });
    }
  }
}
