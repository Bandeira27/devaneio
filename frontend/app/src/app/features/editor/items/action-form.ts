import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { Action } from '@contract/api_responses';
import { MAX_STEPS, stepCount } from '@shared/game/action-edit';
import { replaceAt } from '@shared/game/campaign-edit';
import type { ScriptDoc } from '@shared/game/script';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvNotice } from '@shared/ui/notice/notice';
import { DvSelect } from '@shared/ui/select/select';
import { AmountNote } from '../components/amount-note/amount-note';
import { GameReading } from '../components/game-reading/game-reading';
import { NameIdFields } from '../components/name-id-fields';
import { Script } from '../components/script/script';
import { EditorStore } from '../editor.store';

/**
 * Uma ação própria da campanha: o nome que o jogador vê, quem a usa e quem ela mira, o roteiro dos passos (o teste abre
 * "se passar" e "se falhar") e a frase do servidor. O que ele disse da ação inteira fica no alto; o de um passo, na linha.
 */
@Component({
  selector: 'dv-action-form',
  imports: [
    AmountNote,
    DvDisclosure,
    DvField,
    DvInput,
    DvNotice,
    DvSelect,
    GameReading,
    NameIdFields,
    Script,
  ],
  templateUrl: './action-form.html',
  styleUrl: './action-form.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'dv-stack' },
})
export class ActionForm {
  /** A posição na lista da campanha. */
  readonly position = input.required<number>();

  protected readonly store = inject(EditorStore);
  protected readonly item = computed(() => this.store.campaign()?.actions[this.position()]);
  protected readonly fieldValue = fieldValue;
  protected readonly maxSteps = MAX_STEPS;
  protected readonly stepCount = stepCount;

  protected readonly roles = [
    { value: 'action', label: 'Os jogadores (gasta a vez)' },
    { value: 'host', label: 'Só o anfitrião' },
  ];
  protected readonly aims = [
    { value: '', label: 'Ninguém' },
    { value: 'npc', label: 'Um NPC do local' },
    { value: 'character', label: 'Um personagem' },
    { value: 'location', label: 'Um local ligado' },
  ];

  /** O que o servidor disse desta ação como um todo (o que não é de um passo só). */
  protected readonly problems = computed(() =>
    this.store
      .errors()
      .filter((e) => e.path === `actions.${this.position()}`)
      .map((e) => e.detail || e.message),
  );

  protected patch(action: Action, patch: Partial<Action>): void {
    this.store.replaceIn('actions', this.position(), { ...action, ...patch });
  }

  protected setDoc(doc: ScriptDoc): void {
    this.store.replaceIn('actions', this.position(), doc as Action);
  }

  protected setName(action: Action, name: string): void {
    const index = this.position();
    this.store.rename('action', action.id, name, (c) => ({
      ...c,
      actions: replaceAt(c.actions, index, { ...action, name }),
    }));
  }

  /** O mestre de IA não propõe ação do anfitrião: trocar para ele desmarca a caixa. */
  protected setRole(action: Action, role: string): void {
    this.patch(action, {
      role: role as Action['role'],
      llm: role === 'host' ? false : action.llm,
    });
  }

  protected setParam(action: Action, value: string): void {
    this.patch(action, { param: value === '' ? null : (value as Action['param']) });
  }
}
