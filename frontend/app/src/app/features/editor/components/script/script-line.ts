import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { GROUP_MODES } from '@shared/game/condition-tree';
import { testerChoices, type ActionScope, type RuleCheck } from '@shared/game/rule-edit';
import type { Own } from '@shared/game/campaign-edit';
import type { LineBody, LineValue } from '@shared/game/script';
import { DvBlank } from '@shared/ui/blank/blank';
import { EditorStore } from '../../editor.store';
import { ActionStep } from '../action-step';
import { CheckLine, type CheckParts } from '../check-line';
import { RuleCondition } from '../rule-condition';
import { RuleEffect } from '../rule-effect';
import { RuleTrigger } from '../rule-trigger';

/** Uma palavra do roteiro como se lê: a palavra colorida, o resto da frase e a cor (a do "quando", do "se"...). */
interface Phrase {
  word: string;
  text: string;
  tone: 'quando' | 'se' | 'entao';
}

/**
 * O que há numa linha do roteiro: uma palavra ("se", "então"), ou uma frase com as partes marcadas que se trocam (o
 * evento, a condição, o modo do grupo, o efeito, o passo). Só desenha e avisa o que mudou (`edited`); quem sabe onde a
 * linha mora é o roteiro.
 */
@Component({
  selector: 'dv-script-line',
  imports: [ActionStep, CheckLine, DvBlank, RuleCondition, RuleEffect, RuleTrigger],
  templateUrl: './script-line.html',
  styleUrl: './script-line.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScriptLineView {
  readonly body = input.required<LineBody>();
  /** O começo da frase das condições: "se" numa regra, "começa quando" num marco. */
  readonly head = input('se');
  /** O que vale sem nenhuma condição ("sempre"). */
  readonly empty = input('sempre');
  /** O nome da ação, na primeira linha dela. */
  readonly actionName = input('');
  /** Vale "essa pessoa"? */
  readonly actor = input(false);
  /** Quem usa e quem a ação mira; `null` fora de uma ação. */
  readonly scope = input<ActionScope | null>(null);
  /** O que o servidor disse desta linha, ou `''`. */
  readonly problem = input('');
  /** O marco ou o fato dono das condições: não se oferece a si mesmo. */
  readonly own = input<Own>({});
  readonly edited = output<LineValue>();

  protected readonly store = inject(EditorStore);
  protected readonly words = computed(() => {
    const words = this.store.vocabulary();
    const { beat, fact } = this.own();
    return (
      words && {
        ...words,
        beats: words.beats.filter((b) => b.value !== beat),
        facts: words.facts.filter((f) => f.value !== fact),
      }
    );
  });
  protected readonly modes = GROUP_MODES.map((m) => ({
    value: m.mode,
    label: m.label,
    hint: m.hint,
  }));
  protected readonly difficulties = computed(() =>
    (this.store.rules()?.difficulties ?? []).map((d) => ({ value: d.id, label: d.name })),
  );

  protected readonly testers = computed(() =>
    testerChoices(this.actor()).map((t) => ({
      value: t.value,
      label: t.label,
      disabled: t.reason !== '',
      hint: t.reason || (t.value === 'actor' ? 'Quem o evento afetou' : 'Um de cada vez'),
    })),
  );

  protected editCheck(check: RuleCheck, patch: Partial<CheckParts>): void {
    this.edited.emit({ ...check, ...patch } as RuleCheck);
  }

  protected readonly phrase = computed<Phrase | null>(() => {
    const body = this.body();
    if (body.type !== 'word') {
      return null;
    }
    const nothing = body.count === 0 ? ' (nada acontece)' : '';
    switch (body.word) {
      case 'conditions':
        return {
          word: this.head(),
          tone: this.head() === 'se' ? 'se' : 'quando',
          text:
            body.count === 0 ? `(${this.empty()})` : body.count > 1 ? 'todas estas valerem:' : '',
        };
      case 'effects':
        return { word: 'então', tone: 'entao', text: '' };
      case 'otherwise':
        return { word: 'senão', tone: 'entao', text: '' };
      case 'steps':
        return { word: 'quando', tone: 'quando', text: `alguém usar ${this.actionName()}:` };
      case 'on_pass':
        return { word: 'se', tone: 'se', text: `passar:${nothing}` };
      case 'on_fail':
        return { word: 'se', tone: 'se', text: `falhar:${nothing}` };
    }
  });
}
